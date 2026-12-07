// Packets from a byte stream, and a connection that sends and receives messages over one (node-mavlink's
// createMavLinkStream, send and sendSigned, with the sequence number kept per connection instead of per module).
import { type MavLinkData, Registry } from './data'
import { type MavLinkPacket, MavLinkPacketParser, type MavLinkProtocol, MavLinkProtocolV2 } from './protocol'
import { MavLinkPacketSplitter, type SplitterOptions } from './splitter'
import { type ByteStream, chunks } from './stream'
import type { SigningPolicy } from './signing'
import { TimeoutError, delay, withTimeout } from './timers'
import { REGISTRY as MINIMAL } from './dialects/minimal'
import { REGISTRY as STANDARD } from './dialects/standard'
import { REGISTRY as COMMON } from './dialects/common'
import { REGISTRY as ARDUPILOTMEGA } from './dialects/ardupilotmega'
import { REGISTRY as UAVIONIX } from './dialects/uAvionix'

/** How long `shutdown` waits for the close hooks, all together (ms). */
export const SHUTDOWN_MS = 1000

/** How long `shutdown` waits after the hooks, before it closes the stream (ms). */
export const SHUTDOWN_GRACE_MS = 150

/**
 * Every generated dialect: minimal, standard, common, ardupilotmega and uAvionix.
 *
 * @returns the registry
 */
export function defaultRegistry(): Registry {
  return new Registry([MINIMAL, STANDARD, COMMON, ARDUPILOTMEGA, UAVIONIX])
}

/**
 * The packets in `stream`, until it ends (createMavLinkStream).
 *
 * @param stream the bytes
 * @param options how frames are found
 * @yields {MavLinkPacket} each packet
 */
export async function* packets(stream: ByteStream, options: SplitterOptions = {}): AsyncGenerator<MavLinkPacket> {
  const splitter = new MavLinkPacketSplitter(options)
  const parser = new MavLinkPacketParser()
  for await (const chunk of chunks(stream)) {
    for (const raw of splitter.push(chunk)) {
      yield parser.parse(raw.buffer, raw.timestamp)
    }
  }
}

/** A packet and, when the registry knows its message, the message. */
export interface Received {
  /** The packet. */
  packet: MavLinkPacket
  /** Its message, or null when the registry doesn't know it. */
  message: MavLinkData | null
}

/** How a connection works. */
export interface ConnectionOptions {
  /** The messages to decode (default: `defaultRegistry()`). */
  registry?: Registry
  /** What to send with: version, system id and component id (default: MAVLink 2 from 254/1, as node-mavlink). */
  protocol?: MavLinkProtocol
  /**
   * MAVLink 2 signing (default: none): which received packets to trust (untrusted ones are dropped and counted in the
   * policy) and, unless the policy says otherwise, the key, link id and timestamps that `send` signs with.
   */
  signing?: SigningPolicy | null
}

/**
 * Pauses, never failing.
 *
 * @param ms how long
 */
async function pause(ms: number): Promise<void> {
  await delay(ms).catch(() => undefined)
}

/**
 * Runs `hook` until it ends or `ms` pass, whichever comes first (it isn't stopped, just not waited for).
 *
 * @param hook the hook
 * @param ms how long
 * @returns false when the time ran out; a hook that fails counts as ended
 */
async function within(hook: () => Promise<void>, ms: number): Promise<boolean> {
  try {
    await withTimeout(hook(), ms)
  } catch (error) {
    return !(error instanceof TimeoutError)
  }

  return true
}

/**
 * Waits for a promise, ignoring its failure.
 *
 * @param work the promise
 */
async function ignoreFailure(work: Promise<void>): Promise<void> {
  try {
    await work
  } catch {
    // a close hook that fails stops nothing
  }
}

/**
 * Runs hooks one after the other until they're done or the deadline passes.
 *
 * @param hooks the hooks
 * @param deadline when to stop waiting (ms since 1970)
 */
async function runWithin(hooks: (() => Promise<void>)[], deadline: number): Promise<void> {
  for (const hook of hooks) {
    const left = deadline - Date.now()
    // eslint-disable-next-line no-await-in-loop -- one hook after the other
    if (left <= 0 || !(await within(hook, left))) {
      return
    }
  }
}

/**
 * Whether a packet carries an incompatibility flag this end doesn't understand (only "signed" is defined).
 *
 * @param p the packet
 * @returns true when it must be dropped
 */
function incompatible(p: MavLinkPacket): boolean {
  return (p.header.incompatibilityFlags & ~MavLinkProtocolV2.IFLAG_SIGNED) !== 0
}

/** Messages over a byte stream. */
export class MavLinkConnection {
  /** The messages decoded. */
  readonly registry: Registry
  /** What is sent with. */
  readonly protocol: MavLinkProtocol
  private signingPolicy: SigningPolicy | null
  private seq = 0
  private readonly closeHooks = new Map<number, () => Promise<void>>()
  private nextHook = 0
  private shutting: Promise<void> | null = null
  /**
   * Whether `close()` or `shutdown()` has begun: a sender that holds something on the vehicle sends nothing
   * new from then on, only what lets go.
   */
  closing = false
  private readonly listeners = new Map<number, (r: Received) => void>()
  private nextListener = 0
  private readonly sentListeners = new Set<(message: MavLinkData, bytes: number) => void>()

  /**
   * A connection over a byte stream.
   *
   * @param stream the bytes
   * @param options how it works
   */
  constructor(readonly stream: ByteStream, options: ConnectionOptions = {}) {
    const o = { registry: null, protocol: null, signing: null, ...options }
    this.registry = o.registry ?? defaultRegistry()
    this.protocol = o.protocol ?? new MavLinkProtocolV2()
    this.signingPolicy = o.signing
  }

  /**
   * The signing in use, if any.
   *
   * @returns the signing in use, if any
   */
  get signing(): SigningPolicy | null {
    return this.signingPolicy
  }

  /**
   * Signs and checks with `policy` from now on (null: neither signs nor checks).
   *
   * @param policy the policy
   */
  useSigning(policy: SigningPolicy | null): void {
    this.signingPolicy = policy
  }

  /**
   * The next sequence number (0 to 255, then around again).
   *
   * @returns the number
   */
  private nextSeq(): number {
    const s = this.seq
    this.seq = (this.seq + 1) & 0xFF

    return s
  }

  /**
   * `message` as a frame: signed with the policy's key, link id and next timestamp when the policy signs (MAVLink 2).
   *
   * @param message the message
   * @returns the frame
   */
  private frame(message: MavLinkData): Uint8Array {
    const policy = this.signingPolicy
    const p = this.protocol
    if (policy?.signOutgoing && p instanceof MavLinkProtocolV2) {
      const flags = p.incompatibilityFlags | MavLinkProtocolV2.IFLAG_SIGNED
      const signer = new MavLinkProtocolV2(p.sysid, p.compid, flags)
      signer.compatibilityFlags = p.compatibilityFlags

      return policy.sign(signer.serialize(message, this.nextSeq()))
    }

    return p.serialize(message, this.nextSeq())
  }

  /**
   * Sends `message`.
   *
   * @param message the message
   * @returns the count of bytes sent
   */
  async send(message: MavLinkData): Promise<number> {
    const frame = this.frame(message)
    await this.stream.write(frame)
    this.sentListeners.forEach(hear => hear(message, frame.length))

    return frame.length
  }

  /**
   * Calls `handler` with every message that is sent (unsigned, or signed by the policy).
   *
   * @param handler the handler
   * @returns what stops it
   */
  onSent(handler: (message: MavLinkData, bytes: number) => void): () => void {
    this.sentListeners.add(handler)

    return () => this.sentListeners.delete(handler)
  }

  /**
   * Sends `message` signed with `key` (MAVLink 2 only) for `linkId`, at `timestamp`.
   *
   * @param message the message
   * @param key the 32-byte key
   * @param linkId the link id
   * @param timestamp ms since 1970 (default now)
   * @returns the count of bytes sent
   */
  async sendSigned(message: MavLinkData, key: Uint8Array, linkId = 1, timestamp: number | null = null): Promise<number> {
    const signer = new MavLinkProtocolV2(this.protocol.sysid, this.protocol.compid, MavLinkProtocolV2.IFLAG_SIGNED)
    const frame = signer.sign(signer.serialize(message, this.nextSeq()), linkId, key, timestamp ?? Date.now())
    await this.stream.write(frame)

    return frame.length
  }

  /**
   * Every packet received, decoded when the registry knows its message, until the stream ends. Packets the signing
   * policy doesn't trust are dropped.
   *
   * @yields {Received} each packet with its message
   */
  async* messages(): AsyncGenerator<Received> {
    for await (const p of packets(this.stream, { magicNumbers: this.registry.magicNumbers() })) {
      if (this.trusts(p)) {
        yield this.received(p)
      }
    }
  }

  /**
   * Whether a packet is taken: its incompatibility flags are understood, and the signing policy (if any) trusts it.
   *
   * @param p the packet
   * @returns true when it is taken
   */
  private trusts(p: MavLinkPacket): boolean {
    return !incompatible(p) && (this.signingPolicy?.check(p) ?? null) === null
  }

  /**
   * A packet with its message, when the registry knows it.
   *
   * @param p the packet
   * @returns the packet and its message
   */
  private received(p: MavLinkPacket): Received {
    const info = this.registry.get(p.header.msgid)

    return { packet: p, message: info === null ? null : p.protocol.data(p.payload, info) }
  }

  /**
   * Calls `handler` with every message `run()` receives.
   *
   * @param handler the handler
   * @returns its id, for `off`
   */
  on(handler: (r: Received) => void): number {
    const id = this.nextListener++
    this.listeners.set(id, handler)

    return id
  }

  /**
   * Stops calling the handler `on` returned `id` for.
   *
   * @param id the id
   */
  off(id: number): void {
    this.listeners.delete(id)
  }

  /**
   * Receives until the stream ends, handing every message to the `on` handlers (operations listen this way). Use either
   * this or `messages()`, not both.
   */
  async run(): Promise<void> {
    for await (const r of this.messages()) {
      // A handler may remove itself (or others) while called.
      for (const h of [...this.listeners.values()]) {
        h(r)
      }
    }
  }

  /**
   * The first message (while `run()` runs) that `accept` accepts.
   *
   * @param accept the test
   * @param timeoutMs how long to wait
   * @param signal ends the wait early
   * @returns the message, or null after `timeoutMs` or as soon as `signal` aborts
   */
  waitFor(accept: (r: Received) => boolean, timeoutMs: number, signal: AbortSignal | null = null): Promise<Received | null> {
    return new Promise(resolve => {
      type Wait = { listener: number, timer?: ReturnType<typeof setTimeout>, onAbort: () => void }
      const w: Wait = { listener: -1, onAbort: () => undefined }
      const finish = (r: Received | null): void => {
        this.off(w.listener)
        clearTimeout(w.timer)
        signal?.removeEventListener('abort', w.onAbort)
        resolve(r)
      }
      if (signal?.aborted) {
        finish(null)

        return
      }
      w.onAbort = (): void => finish(null)
      w.listener = this.on(r => accept(r) && finish(r))
      w.timer = setTimeout(() => finish(null), timeoutMs)
      signal?.addEventListener('abort', w.onAbort, { once: true })
    })
  }

  /**
   * Calls `hook` when the connection closes, BEFORE the stream is closed (a sender that holds something on the vehicle
   * starts its release there). A hook that throws stops neither the others nor the closing of the stream.
   *
   * @param hook the hook
   * @returns the function that takes the hook off again (a hook stays for the life of the connection otherwise)
   */
  onClose(hook: () => Promise<void>): () => void {
    const id = this.nextHook++
    this.closeHooks.set(id, hook)

    return () => {
      this.closeHooks.delete(id)
    }
  }

  /**
   * The hooks, taken off (each runs once).
   *
   * @returns the hooks
   */
  private takeHooks(): (() => Promise<void>)[] {
    const hooks = [...this.closeHooks.values()]
    this.closeHooks.clear()

    return hooks
  }

  /**
   * Closes the stream at once. The hooks are STARTED first but not waited for, and on a socket the stream closing can
   * take what they wrote with it (seen against SITL over TCP). A caller with something to say before the link goes uses
   * `shutdown`.
   */
  close(): void {
    this.closing = true

    try {
      for (const h of this.takeHooks()) {
        void ignoreFailure(h())
      }
    } finally {
      this.stream.close()
    }
  }

  /**
   * Runs the close hooks one after the other, waits for each to finish, then closes the stream (a hook that fails keeps
   * it open no longer, nor stops the hooks after it). The hooks together may take `SHUTDOWN_MS`; a second call while
   * the first is under way waits for the same shutdown.
   */
  async shutdown(): Promise<void> {
    this.closing = true
    this.shutting ??= this.runShutdown()
    await this.shutting
  }

  /** Runs the hooks within the deadline, gives the other end time to read, and closes the stream. */
  private async runShutdown(): Promise<void> {
    const hooks = this.takeHooks()
    try {
      await runWithin(hooks, Date.now() + SHUTDOWN_MS)

      if (hooks.length > 0) {
        // What the hooks wrote has to be READ by the other end before the socket goes: a socket that closes with data
        // unread resets the link, and the reset takes our last frame with it (seen against SITL).
        await pause(SHUTDOWN_GRACE_MS)
      }
    } finally {
      this.stream.close()
    }
  }
}
