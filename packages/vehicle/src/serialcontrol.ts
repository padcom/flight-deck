// SERIAL_CONTROL as a byte stream: the vehicle's MAVLink shell (SERIAL_CONTROL_DEV_SHELL) or one of its serial ports (a
// GPS, a telemetry radio: SERIAL_CONTROL_DEV_TELEM1 .. GPS2, SERIAL0 .. SERIAL9), reached over the MAVLink link, as a
// `ByteStream`.
//
// What the MAVLink specification says (SERIAL_CONTROL, SERIAL_CONTROL_DEV, SERIAL_CONTROL_FLAG), and ArduPilot's
// documentation of the MAVLink shell and of GCS pass-through, which this client is built to:
//  - a SERIAL_CONTROL carries at most 70 bytes (`count` says how many of `data` are meant) for one `device`; a message
//    with no bytes is allowed (it changes only the baud rate, or just asks for what the device has);
//  - `baudrate` 0 changes nothing; anything else sets the port's speed;
//  - flags: REPLY marks the vehicle's answer; RESPOND asks for one (without it the vehicle answers nothing); EXCLUSIVE
//    takes the port from whatever uses it (the GPS driver, a MAVLink link) for SERIAL_CONTROL alone, and the port is
//    handed back by a request WITHOUT it; BLOCKING blocks on writes; MULTI asks for replies until the port is drained;
//  - `timeout` is how long the vehicle may wait for reply data (ms);
//  - the vehicle sends only when asked: what a device says is read by asking again and again (here: an empty request
//    every `pollMs` while the stream is open).
// So: `write` sends the bytes in SERIAL_CONTROL messages of 70 bytes (RESPOND | EXCLUSIVE, MULTI on the last), `read`
// gives the bytes of the replies for that device from the target, and `close` (or `release`) sends ONE message without
// EXCLUSIVE and with no bytes: the port goes back to its driver. Nothing but the release is sent once the stream is
// closing, and the release goes out after a write that is under way (a chunk that still held EXCLUSIVE after it would
// take the port again).
// `conn.run()` must be running: the replies are read from it. When the connection closes (`conn.close()` or
// `conn.shutdown()`), the stream releases the port and closes too.
import {
  type ByteStream, Channel, type MavLinkConnection, type Received, SerialControl, SerialControlFlag, delay,
} from '@flight-deck/mavlink'
import { type Target, from } from './operations'

/** The most bytes one SERIAL_CONTROL carries. */
export const SERIAL_CONTROL_BYTES = 70

/** How often an empty request asks the vehicle for what the device said (ms): the default. */
export const SERIAL_POLL_MS = 50

/** How many times the release is tried when it cannot be written (a poll period apart), before `releaseFailed` is set. */
export const SERIAL_RELEASE_TRIES = 3

/** What `send` did with a message: written. */
const SENT = 0
/** What `send` did with a message: not written (the stream or the connection is closing). */
const SKIPPED = 1
/** What `send` did with a message: the write threw. */
const FAILED = 2

/** Why a `write` failed: `SERIAL_CLOSED` (the stream is closed, or closed while the bytes were being sent). */
export class SerialControlError extends Error {
  /**
   * An error.
   *
   * @param code `SERIAL_CLOSED`
   * @param message what happened
   */
  constructor(readonly code: string, message: string) {
    super(message)
    this.name = 'SerialControlError'
  }
}

/** Which device, and how to talk to it. */
export interface SerialControlOptions {
  /** The device: a `SerialControlDev` (`DEV_SHELL` for the MAVLink shell, `SERIAL0` + n for serial port n, ...). */
  device: number
  /** The port's speed (bits/s), set with the first message; 0 or none leaves it as it is. */
  baudrate?: number
  /** How long the vehicle may wait for reply data (ms; SERIAL_CONTROL's `timeout`; default 0: it answers with what it has). */
  timeoutMs?: number
  /** How often an empty request asks for what the device said (ms; default `SERIAL_POLL_MS`, at least 1). */
  pollMs?: number
}

/**
 * Waits `ms`; an aborted wait is the end of it.
 *
 * @param ms how long
 */
async function nap(ms: number): Promise<void> {
  try {
    await delay(ms)
  } catch {
    // an aborted wait is the end of it
  }
}

/**
 * What was thrown, as an Error.
 *
 * @param error what was thrown
 * @returns the error
 */
function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error))
}

/**
 * The flags of a chunk of data.
 *
 * @param last whether it is the last chunk of a write
 * @returns RESPOND | EXCLUSIVE, and MULTI on the last
 */
function chunkFlags(last: boolean): number {
  return SerialControlFlag.RESPOND | SerialControlFlag.EXCLUSIVE | (last ? SerialControlFlag.MULTI : 0)
}

/**
 * A device of the vehicle (its MAVLink shell, or a serial port) as a `ByteStream`, over SERIAL_CONTROL. It begins at
 * once: the first request (which sets the baud rate, when one is given) is sent by the constructor, and polling starts
 * with it.
 *
 * @example
 * const shell = new SerialControlStream(conn, { system: 1, component: 1 }, { device: SerialControlDev.DEV_SHELL })
 * await shell.write(new TextEncoder().encode("ver\n"))
 * const out = await shell.read()
 * await shell.release()
 */
export class SerialControlStream implements ByteStream {
  /** The device. */
  readonly device: number
  /** The port's speed (0: left as it is). */
  readonly baudrate: number
  /** How long the vehicle may wait for reply data (ms). */
  readonly timeoutMs: number
  /** How often an empty request asks for what the device said (ms). */
  readonly pollMs: number
  /** How many SERIAL_CONTROL messages were written (polls, chunks of data and releases). */
  sent = 0
  /** How many of the messages written were polls. */
  polls = 0
  /** How many writes failed. */
  failed = 0
  /** How many releases were written. */
  released = 0
  /**
   * Whether the last release could not be written in `SERIAL_RELEASE_TRIES` tries: the vehicle may still hold the port
   * for SERIAL_CONTROL. A later `release()` tries again.
   */
  releaseFailed = false
  /** What the last write that failed threw. */
  lastError: Error | null = null
  /** How many replies for this device came. */
  replies = 0
  /** How many bytes the replies carried. */
  received = 0
  private readonly incoming = new Channel<Uint8Array>()
  private closed = false
  /** Whether the baud rate is still to be sent (it goes with the first message only). */
  private baudOwed: boolean
  /** A message is being written (the next waits for it: the release must not overtake a chunk). */
  private writing = false
  private readonly listener: number
  private timer?: ReturnType<typeof setInterval>
  private unhook: (() => void) | null
  /** The release under way (what a second `release` waits for). */
  private releasing: Promise<void> | null = null

  /**
   * A stream; it starts polling at once.
   *
   * @param conn the connection
   * @param target the vehicle
   * @param options the device and how to talk to it
   */
  constructor(readonly conn: MavLinkConnection, readonly target: Target, options: SerialControlOptions) {
    this.device = options.device
    this.baudrate = options.baudrate ?? 0
    this.timeoutMs = options.timeoutMs ?? 0
    this.pollMs = Math.max(1, options.pollMs ?? SERIAL_POLL_MS)
    this.baudOwed = this.baudrate !== 0
    this.listener = conn.on(r => this.take(r))
    this.unhook = conn.onClose(() => this.release())
    this.poll()
    this.timer = setInterval(() => this.poll(), this.pollMs)
  }

  /**
   * Whether the stream was closed (by `close`, `release` or the connection closing).
   *
   * @returns true once closed
   */
  get isClosed(): boolean {
    return this.closed
  }

  /**
   * The next bytes the device sent.
   *
   * @returns the bytes; null once the stream is closed
   */
  read(): Promise<Uint8Array | null> {
    return this.incoming.receive()
  }

  /**
   * Sends `bytes` to the device, 70 bytes to a message, in order with earlier writes. Throws `SERIAL_CLOSED` when the
   * stream is closed, or closes before the last message is sent; a message that cannot be written throws what the
   * connection threw.
   *
   * @param bytes the bytes
   */
  async write(bytes: Uint8Array): Promise<void> {
    if (this.closed) {
      throw new SerialControlError('SERIAL_CLOSED', 'the SERIAL_CONTROL stream is closed')
    }
    for (let at = 0; at < bytes.length; at += SERIAL_CONTROL_BYTES) {
      const n = Math.min(SERIAL_CONTROL_BYTES, bytes.length - at)
      const m = this.message(chunkFlags(at + n >= bytes.length), bytes.slice(at, at + n))
      // eslint-disable-next-line no-await-in-loop -- one chunk after the other
      this.check(await this.send(m, false), at, bytes.length)
    }
  }

  /** Stops polling, ends `read` (null), and starts the release; returns at once (`release` is the one to await). */
  close(): void {
    void this.release()
  }

  /**
   * Closes the stream and hands the port back: ONE message without EXCLUSIVE, after a write that is under way. Safe to
   * call again (a release that failed is tried again). It does not throw: `releaseFailed` says whether the release got
   * out.
   */
  async release(): Promise<void> {
    this.stop()

    if (this.releasing !== null) {
      await this.releasing

      return
    }
    this.releasing = this.letGo()
    await this.releasing
    this.releasing = null
  }

  /**
   * Throws when a chunk of a write did not go.
   *
   * @param done what `send` did
   * @param at where the chunk is in the write
   * @param total the bytes of the write
   */
  private check(done: number, at: number, total: number): void {
    if (done === SKIPPED) {
      throw new SerialControlError('SERIAL_CLOSED', `the SERIAL_CONTROL stream closed after ${at} of ${total} bytes were sent`)
    }
    const error = this.lastError
    if (done === FAILED && error !== null) {
      throw error
    }
  }

  /** Stops everything but the release: no poll, no chunk, no reply is taken; `read` gives null. */
  private stop(): void {
    if (this.closed) {
      return
    }
    this.closed = true
    clearInterval(this.timer)
    delete this.timer
    this.conn.off(this.listener)
    this.incoming.close()
  }

  /** Writes the release, a few times when it cannot be written. */
  private async letGo(): Promise<void> {
    this.releaseFailed = false

    for (let i = 0; i < SERIAL_RELEASE_TRIES; i++) {
      // eslint-disable-next-line no-await-in-loop -- one try after the other
      if (await this.send(this.message(0, new Uint8Array(0)), true) === SENT) {
        this.wasReleased()

        return
      }
      if (i + 1 < SERIAL_RELEASE_TRIES) {
        // eslint-disable-next-line no-await-in-loop -- one try after the other
        await nap(this.pollMs)
      }
    }
    this.releaseFailed = true
  }

  /** Counts the release, and stops listening for the connection's close. */
  private wasReleased(): void {
    this.released += 1
    const off = this.unhook
    this.unhook = null
    off?.()
  }

  /** An empty request: what has the device said? Skipped while a message is being written (it is asking already). */
  private poll(): void {
    if (this.closed || this.writing) {
      return
    }
    this.polls += 1
    const flags = SerialControlFlag.RESPOND | SerialControlFlag.EXCLUSIVE | SerialControlFlag.MULTI
    void this.send(this.message(flags, new Uint8Array(0)), false)
  }

  /**
   * Whether a message is not to be written: nothing but a release is written once the stream is closed, or the
   * connection is closing.
   *
   * @param isRelease whether it is the release
   * @returns true to skip it
   */
  private skips(isRelease: boolean): boolean {
    return !isRelease && (this.closed || this.conn.closing)
  }

  /** Until the message before is written. */
  private async waitTurn(): Promise<void> {
    while (this.writing) {
      // eslint-disable-next-line no-await-in-loop -- one look after the other
      await nap(1)
    }
  }

  /**
   * Writes `m` once the message before it is written.
   *
   * @param m the message
   * @param isRelease whether it is the release
   * @returns `SENT`, `SKIPPED` (see `skips`) or `FAILED` (the write threw: counted in `failed`, and kept in `lastError`)
   */
  private async send(m: SerialControl, isRelease: boolean): Promise<number> {
    // no await when it is free: the message starts at once, as in Pikoc (the first poll goes before a close that follows)
    if (this.writing) {
      await this.waitTurn()
    }

    if (this.skips(isRelease)) {
      return SKIPPED
    }
    this.writing = true

    try {
      await this.conn.send(m)
      this.sent += 1

      return SENT
    } catch (error) {
      this.failed += 1
      this.lastError = asError(error)

      return FAILED
    } finally {
      this.writing = false
    }
  }

  /**
   * A SERIAL_CONTROL to the device; the baud rate goes with the first one that takes the port.
   *
   * @param flags its flags
   * @param bytes its bytes (70 at most)
   * @returns the message
   */
  private message(flags: number, bytes: Uint8Array): SerialControl {
    const m = new SerialControl()
    m.targetSystem = this.target.system
    m.targetComponent = this.target.component
    m.device = this.device
    m.flags = flags
    m.timeout = this.timeoutMs

    if (this.baudOwed && (flags & SerialControlFlag.EXCLUSIVE) !== 0) {
      m.baudrate = this.baudrate
      this.baudOwed = false
    }
    m.count = bytes.length
    m.data = [...bytes]

    return m
  }

  /**
   * Whether a SERIAL_CONTROL is a reply for this device, from the target, while the stream is open.
   *
   * @param m the message
   * @param r the packet it came in
   * @returns true when it is
   */
  private isMine(m: SerialControl, r: Received): boolean {
    return !this.closed && (m.flags & SerialControlFlag.REPLY) !== 0 && m.device === this.device && from(r, this.target)
  }

  /**
   * Takes a reply: a SERIAL_CONTROL with REPLY, for this device, from the target.
   *
   * @param r a message
   */
  private take(r: Received): void {
    const m = r.message
    if (!(m instanceof SerialControl) || !this.isMine(m, r)) {
      return
    }
    this.replies += 1
    const n = Math.min(m.count, SERIAL_CONTROL_BYTES, m.data.length)
    if (n === 0) {
      return
    }
    this.received += n
    this.incoming.send(Uint8Array.from(m.data.slice(0, n)))
  }
}
