// Several links under one connection (https://mavlink.io/en/guide/routing.html).
//
// A `MavLinkRouter` is a `ByteStream` that a `MavLinkConnection` can sit on. Each link added to it is another byte stream
// (a serial port, a UDP peer, a TCP connection). The router
//   - reads whole, checked frames from every link and hands them on in one stream, once: a frame that arrives on a
//     second link (redundant links) is delivered once, found by its sender, sequence number, message id and checksum,
//     and by having identical bytes;
//   - learns which link reaches which system and component, from what each link delivers;
//   - sends an outgoing frame only to the links that reach its target system and component, or to all links when it is
//     a broadcast or its target has not been heard yet, and falls back to the other links when the ones that reach the
//     target fail;
//   - with `forward`, passes what one link delivers on to the others by the same rules, never back to the link it came
//     from (a ground station that bridges a radio and a companion computer, say).
// Operations (`ParamList` and the rest) already match replies by target system and component, so with the router in
// place they work with more than one vehicle on a connection.
//
// The router sits below the connection, so it does not check signatures: it learns routes from every frame that is well
// formed, signed or not, and passes frames on byte for byte. Put a `SigningPolicy` on the connection to refuse what is
// not signed; the routes a forged frame teaches only steer where a message goes, they do not make it be believed.
import type { MessageInfo, Registry } from './data'
import { MavLinkError, type MavLinkPacket, MavLinkPacketParser } from './protocol'
import { MavLinkPacketSplitter } from './splitter'
import type { ByteStream } from './stream'
import { defaultRegistry } from './connection'
import { byteAt } from './bytes'

/** The options of a router. */
export interface RouterOptions {
  /** Pass what one link delivers on to the others (default false). */
  forward?: boolean
  /**
   * Go on reading when every link has ended, until `close()` (default false: reads end then). For an application that
   * adds a new link when one drops (a vehicle that restarted, a cable put back): the connection on the router keeps
   * running, and so do the operations on it.
   */
  keepOpen?: boolean
  /** How long a delivered frame is remembered, to drop its duplicate from another link (default 1000 ms). */
  dedupeMs?: number
  /** How long a system stays reachable through a link after it was last heard on it (default 10 s). */
  routeTtlMs?: number
  /**
   * How many senders (system and component) the router remembers per link, the least recently heard going first
   * (default 256; at least 1).
   */
  maxRoutesPerLink?: number
  /** How many frames may wait to be read; past that the oldest are dropped (default 4096; at least 1). */
  maxQueued?: number
  /**
   * How many writes may wait behind one that has not finished on a link; past that, writes to that link are refused
   * rather than piled up (default 256; at least 1).
   */
  maxWaitingWrites?: number
  /**
   * How long `write` waits for a link to take a frame before it tries the others, or gives up (default 3000 ms; at least
   * 1). A write that has not settled by then goes on in the background.
   */
  writeTimeoutMs?: number
  /** The messages whose target fields are looked up (default: `defaultRegistry()`). */
  registry?: Registry
}

/** What the router knows about a link. */
export interface LinkInfo {
  /** Its id. */
  id: number
  /** Whether the link is in use: it still delivers and has not failed to take a frame. */
  up: boolean
  /** Frames it delivered, duplicates included. */
  frames: number
  /** Of those, the ones that had already arrived on another link. */
  duplicates: number
}

/** A link of a router. */
class Link {
  /** Whether it still delivers (false once its stream ends or fails to read). */
  up = true
  /** Whether it failed to take a frame: it is not written to again. */
  failed = false
  /** Frames it delivered. */
  frames = 0
  /** Of those, duplicates. */
  duplicates = 0
  /** Writes that failed. */
  writeErrors = 0
  /** Writes refused because too many were already waiting behind a stalled one. */
  skipped = 0
  /** Writes that waited so long for their turn (or for the link to be usable again) that they were not sent. */
  expired = 0
  /** The senders heard on it, by (system * 256 + component), in order of when they were last heard. */
  readonly heard = new Map<number, number>()
  /** Writes go one at a time: whoever holds the link writes, the others wait their turn. */
  busy = false
  /** The writes waiting their turn. */
  waiters: ((value: boolean) => void)[] = []

  /**
   * A link.
   *
   * @param id its id
   * @param stream its bytes
   */
  constructor(readonly id: number, readonly stream: ByteStream) {}

  /**
   * Whether to write to it and route to it.
   *
   * @returns true when it is up and has not failed
   */
  usable(): boolean {
    return this.up && !this.failed
  }
}

/** A frame delivered, when, and over which link. */
interface Seen {
  /** When (ms since 1970). */
  at: number
  /** The link. */
  link: number
  /** The frame. */
  frame: Uint8Array
}

/** What a dropped slot of the read queue holds. */
const EMPTY = new Uint8Array(0)

/** How many delivered frames are remembered at most. */
const RECENT = 4096

/** Where a frame is addressed (0: everyone). */
interface Addressee {
  /** The target system. */
  system: number
  /** The target component. */
  component: number
}

/** Everyone. */
const NONE: Addressee = { system: 0, component: 0 }

/**
 * Whether two frames have the same bytes.
 *
 * @param a one
 * @param b the other
 * @returns true when they do
 */
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i])
}

/**
 * The value of a one-byte target field of a message (0 when it has none).
 *
 * @param info the message
 * @param payload its payload
 * @param source the field's name in the XML
 * @returns the value
 */
function targetField(info: MessageInfo, payload: Uint8Array, source: string): number {
  const f = info.fields.find(x => x.source === source)

  return f === undefined ? 0 : byteAt(payload, f.offset)
}

/**
 * Parses a frame.
 *
 * @param parser the parser
 * @param frame the frame
 * @returns the packet, or null when it is not a frame that can be read
 */
function parsed(parser: MavLinkPacketParser, frame: Uint8Array): MavLinkPacket | null {
  try {
    return parser.parse(frame)
  } catch {
    return null
  }
}

/** Writes of one frame to several links together: the first link that takes it decides. */
class Race {
  /** The links whose write settled. */
  readonly settled: number[] = []
  /** The timer of the time limit. */
  timer: ReturnType<typeof setTimeout> | undefined = undefined
  private outstanding: number
  private decided = false

  /**
   * A race.
   *
   * @param count the links written to
   * @param resolve told whether a link took the frame, once
   */
  constructor(count: number, private readonly resolve: (taken: boolean) => void) {
    this.outstanding = count
  }

  /**
   * Decides, unless decided already.
   *
   * @param taken whether a link took the frame
   */
  decide(taken: boolean): void {
    if (!this.decided) {
      this.decided = true
      this.resolve(taken)
    }
  }

  /**
   * A link's write settled: true as soon as one takes it, false once all have settled without one.
   *
   * @param linkId the link
   * @param taken whether it took the frame
   */
  settle(linkId: number, taken: boolean): void {
    this.settled.push(linkId)
    this.outstanding -= 1

    if (this.outstanding === 0) {
      clearTimeout(this.timer)
    }
    if (taken || this.outstanding === 0) {
      this.decide(taken)
    }
  }
}

/** Several links as one byte stream. */
export class MavLinkRouter implements ByteStream {
  /** Whether what one link delivers is passed on to the others. */
  readonly forward: boolean
  /** Whether reads go on when every link has ended. */
  readonly keepOpen: boolean
  /** How long a delivered frame is remembered (ms). */
  readonly dedupeMs: number
  /** How long a route lasts (ms). */
  readonly routeTtlMs: number
  /** Senders remembered per link. */
  readonly maxRoutesPerLink: number
  /** Frames that may wait to be read. */
  readonly maxQueued: number
  /** Writes that may wait behind a stalled one on a link. */
  readonly maxWaitingWrites: number
  /** How long a write waits for a link (ms). */
  readonly writeTimeoutMs: number
  private readonly registry: Registry
  private readonly links: Link[] = []
  /**
   * For each sender (system * 256 + component) heard on some link, the links it was heard on. Which links reach a system
   * is looked up here, not by going through every route.
   */
  private readonly index = new Map<number, number[]>()
  /** Frames delivered lately, by sender, sequence number, message id and checksum (in the order they were delivered). */
  private readonly recent = new Map<string, Seen>()
  private queue: Uint8Array[] = []
  private head = 0
  private waiting: ((value: Uint8Array | null) => void) | null = null
  private closed = false
  private forwarded = 0
  private dropped = 0

  /**
   * A router with no links yet.
   *
   * @param options how it routes
   */
  constructor(options: RouterOptions = {}) {
    const o = {
      forward: false, keepOpen: false, dedupeMs: 1000, routeTtlMs: 10_000, maxRoutesPerLink: 256, maxQueued: 4096,
      maxWaitingWrites: 256, writeTimeoutMs: 3000, registry: null, ...options,
    }
    this.forward = o.forward
    this.keepOpen = o.keepOpen
    this.dedupeMs = o.dedupeMs
    this.routeTtlMs = o.routeTtlMs
    this.maxRoutesPerLink = Math.max(1, o.maxRoutesPerLink)
    this.maxQueued = Math.max(1, o.maxQueued)
    this.maxWaitingWrites = Math.max(1, o.maxWaitingWrites)
    this.writeTimeoutMs = Math.max(1, o.writeTimeoutMs)
    this.registry = o.registry ?? defaultRegistry()
  }

  /**
   * Adds a link and starts reading it.
   *
   * @param stream the link's bytes
   * @returns its id (0, 1, 2, ...)
   */
  addLink(stream: ByteStream): number {
    const link = new Link(this.links.length, stream)
    this.links.push(link)
    void this.pump(link)

    return link.id
  }

  /**
   * What the router knows about each link.
   *
   * @returns one entry per link
   */
  linkInfo(): LinkInfo[] {
    return this.links.map(l => ({ id: l.id, up: l.usable(), frames: l.frames, duplicates: l.duplicates }))
  }

  /**
   * The links that reach `system` (and `component`, unless 0) and have been heard from lately.
   *
   * @param system the system id
   * @param component the component id (0: any)
   * @returns the link ids
   */
  linksTo(system: number, component: number): number[] {
    return this.reaching(system, component, Date.now(), -1)
  }

  /**
   * How many frames the router passed on to another link.
   *
   * @returns the count
   */
  forwardedCount(): number {
    return this.forwarded
  }

  /**
   * How many duplicate frames it dropped, over all links.
   *
   * @returns the count
   */
  duplicateCount(): number {
    return this.links.reduce((n, l) => n + l.duplicates, 0)
  }

  /**
   * How many frames were dropped from the queue because nobody read them in time.
   *
   * @returns the count
   */
  droppedCount(): number {
    return this.dropped
  }

  /**
   * How many frames wait to be read.
   *
   * @returns the count
   */
  queuedCount(): number {
    return this.queue.length - this.head
  }

  /**
   * How many slots the read queue holds in memory (the frames waiting, plus dropped ones not yet compacted).
   *
   * @returns the count
   */
  queuedSlots(): number {
    return this.queue.length
  }

  /**
   * How many writes were refused because a link had too many waiting behind a stalled write.
   *
   * @returns the count
   */
  skippedWrites(): number {
    return this.links.reduce((n, l) => n + l.skipped, 0)
  }

  /**
   * How many writes were not sent because they waited too long for their turn on a link.
   *
   * @returns the count
   */
  expiredWrites(): number {
    return this.links.reduce((n, l) => n + l.expired, 0)
  }

  /**
   * How many senders are remembered, over all links.
   *
   * @returns the count
   */
  routeCount(): number {
    return this.links.reduce((n, l) => n + l.heard.size, 0)
  }

  /**
   * The next frame from any link, once.
   *
   * @returns the frame; null when every link has ended (or after `close()`)
   */
  read(): Promise<Uint8Array | null> {
    if (this.head < this.queue.length) {
      return Promise.resolve(this.shift())
    }
    if (this.ended()) {
      return Promise.resolve(null)
    }

    return new Promise(resolve => {
      this.waiting = resolve
    })
  }

  /**
   * The frame at the head of the queue, taken off it.
   *
   * @returns the frame
   */
  private shift(): Uint8Array {
    const f = this.queue[this.head]!
    // The slot lets go of the frame, so a consumer that does not catch up does not keep consumed frames.
    this.queue[this.head] = EMPTY
    this.head += 1

    if (this.head === this.queue.length) {
      this.queue = []
      this.head = 0
    }

    return f
  }

  /**
   * Sends a frame on the links that reach its target; on all of them when it is a broadcast or the target has not been
   * heard yet; and on the others when the ones that reach it fail. A link that fails to take a frame is marked down and
   * left alone until it next delivers a frame. Throws a `NO_LINK` MavLinkError when no link took the frame, or there is
   * none.
   *
   * @param bytes the frame
   */
  async write(bytes: Uint8Array): Promise<void> {
    const to = this.addressee(bytes)
    const tried = to.system === 0 ? [] : this.reaching(to.system, to.component, Date.now(), -1)
    let accepted = await this.sendToAny(tried, bytes)
    if (!accepted) {
      const rest = this.links.filter(l => l.usable() && !tried.includes(l.id)).map(l => l.id)
      accepted = await this.sendToAny(rest, bytes)
    }
    if (!accepted) {
      throw this.noLink()
    }
  }

  /**
   * The error of a frame no link took.
   *
   * @returns the error
   */
  private noLink(): MavLinkError {
    return new MavLinkError('NO_LINK', this.links.length === 0 ? 'the router has no links' : 'no link took the frame')
  }

  /** Closes every link; reads end. */
  close(): void {
    this.closed = true

    for (const l of this.links) {
      l.up = false
      l.stream.close()
    }
    this.wake()
  }

  /**
   * Whether reads have ended.
   *
   * @returns true after `close()`, or when every link has ended (unless `keepOpen`)
   */
  private ended(): boolean {
    if (this.closed) {
      return true
    }
    if (this.links.length === 0 || this.keepOpen) {
      return false
    }

    return !this.links.some(l => l.up)
  }

  /** Ends a waiting read once reads have ended. */
  private wake(): void {
    const w = this.waiting
    if (w !== null && this.ended()) {
      this.waiting = null
      w(null)
    }
  }

  /**
   * Reads a link until it ends (a link that fails ends like one that closes).
   *
   * @param link the link
   */
  private async pump(link: Link): Promise<void> {
    const splitter = new MavLinkPacketSplitter({ magicNumbers: this.registry.magicNumbers() })
    const parser = new MavLinkPacketParser()
    try {
      // eslint-disable-next-line no-await-in-loop -- one read after the other
      for (let chunk = await link.stream.read(); chunk !== null; chunk = await link.stream.read()) {
        this.arrivedAll(link, splitter.push(chunk), parser)
      }
    } catch {
      // A link that fails ends like one that closes.
    }
    this.linkEnded(link)
  }

  /**
   * A link ended: it is down, and a waiting read may end.
   *
   * @param link the link
   */
  private linkEnded(link: Link): void {
    link.up = false
    this.wake()
  }

  /**
   * Takes the frames a link delivered.
   *
   * @param link the link
   * @param frames the frames
   * @param parser the link's parser
   */
  private arrivedAll(link: Link, frames: { buffer: Uint8Array }[], parser: MavLinkPacketParser): void {
    for (const raw of frames) {
      this.arrived(link, raw.buffer, parser)
    }
  }

  /**
   * Takes a frame a link delivered: learns the route, drops a duplicate, queues it, and forwards it.
   *
   * @param link the link
   * @param frame the frame
   * @param parser the link's parser
   */
  private arrived(link: Link, frame: Uint8Array, parser: MavLinkPacketParser): void {
    const now = Date.now()
    const p = parsed(parser, frame)
    if (p === null) {
      // Not a frame it can read: skipped, and the link goes on.
      return
    }
    link.frames += 1
    // A link that delivers a frame is alive: one failed write (a transient error) does not keep it down.
    link.failed = false
    this.hear(link, p.header.sysid * 256 + p.header.compid, now)
    this.forget(now)

    if (!this.remember(link, p, frame, now)) {
      link.duplicates += 1

      return
    }
    this.deliver(frame)

    if (this.forward) {
      this.forwardFrom(link, frame, now)
    }
  }

  /**
   * Remembers a frame as delivered, unless it is a duplicate.
   *
   * @param link the link it came on
   * @param p the packet
   * @param frame its bytes
   * @param now ms since 1970
   * @returns false for a duplicate
   */
  private remember(link: Link, p: MavLinkPacket, frame: Uint8Array, now: number): boolean {
    const h = p.header
    const key = `${h.sysid}/${h.compid}/${h.seq}/${h.msgid}/${p.crc}`
    const before = this.recent.get(key)
    // A duplicate is the same bytes, delivered by another link. The same link repeating a frame is a new message: the
    // sequence number is one byte and goes round in under a second on a busy link.
    if (before !== undefined && before.link !== link.id && sameBytes(before.frame, frame)) {
      return false
    }
    this.recent.delete(key)
    this.recent.set(key, { at: now, link: link.id, frame })

    return true
  }

  /**
   * Hands a frame to the waiting read, or queues it (dropping the oldest past the cap).
   *
   * @param frame the frame
   */
  private deliver(frame: Uint8Array): void {
    const w = this.waiting
    if (w !== null) {
      this.waiting = null
      w(frame)

      return
    }
    if (this.queue.length - this.head >= this.maxQueued) {
      this.dropOldest()
    }
    this.queue.push(frame)
  }

  /**
   * The oldest frame goes: its slot is emptied so the frame can be freed, and the array is compacted once as many slots
   * as the cap are dead, so memory stays under twice the cap.
   */
  private dropOldest(): void {
    this.queue[this.head] = EMPTY
    this.head += 1
    this.dropped += 1

    if (this.head >= this.maxQueued) {
      this.queue = this.queue.slice(this.head)
      this.head = 0
    }
  }

  /**
   * Passes a frame on to the other links that should have it.
   *
   * @param link the link it came on
   * @param frame the frame
   * @param now ms since 1970
   */
  private forwardFrom(link: Link, frame: Uint8Array, now: number): void {
    const to = this.addressee(frame)
    const targets = to.system === 0 ? this.others(link.id) : this.reaching(to.system, to.component, now, link.id)
    for (const id of targets) {
      this.forwarded += 1
      void this.sendTo(this.links[id]!, frame, now + this.writeTimeoutMs)
    }
  }

  /**
   * Notes that `source` was heard on `link` at `now`, and forgets the senders on that link that were heard longest ago
   * when they are stale or past the cap.
   *
   * @param link the link
   * @param source system * 256 + component
   * @param now ms since 1970
   */
  private hear(link: Link, source: number, now: number): void {
    const known = link.heard.has(source)
    link.heard.delete(source)
    link.heard.set(source, now)

    if (!known) {
      this.indexRoute(link, source)
    }
    // The oldest is first: the map is kept in the order the senders were last heard.
    for (let first = this.oldest(link); first !== null && this.stale(link, first[1], now); first = this.oldest(link)) {
      this.forgetRoute(link, first[0])
    }
  }

  /**
   * Notes in the index that `source` is heard on `link`.
   *
   * @param link the link
   * @param source system * 256 + component
   */
  private indexRoute(link: Link, source: number): void {
    const list = this.index.get(source) ?? []
    if (!list.includes(link.id)) {
      list.push(link.id)
    }
    this.index.set(source, list)
  }

  /**
   * The sender heard longest ago on a link.
   *
   * @param link the link
   * @returns the sender and when, or null when none is remembered
   */
  private oldest(link: Link): [number, number] | null {
    const e = link.heard.entries().next()

    return e.done ? null : e.value
  }

  /**
   * Whether the oldest route of a link goes: past the cap, or not heard for too long.
   *
   * @param link the link
   * @param at when the oldest sender was heard
   * @param now ms since 1970
   * @returns true when it goes
   */
  private stale(link: Link, at: number, now: number): boolean {
    return link.heard.size > this.maxRoutesPerLink || now - at > this.routeTtlMs
  }

  /**
   * Forgets that `source` is heard on `link`.
   *
   * @param link the link
   * @param source system * 256 + component
   */
  private forgetRoute(link: Link, source: number): void {
    link.heard.delete(source)
    const on = this.index.get(source)
    if (on === undefined) {
      return
    }
    const rest = on.filter(id => id !== link.id)
    if (rest.length === 0) {
      this.index.delete(source)
    } else {
      this.index.set(source, rest)
    }
  }

  /**
   * Every other link that is in use (a broadcast goes to them all).
   *
   * @param except the link left out
   * @returns the link ids
   */
  private others(except: number): number[] {
    return this.links.filter(l => l.usable() && l.id !== except).map(l => l.id)
  }

  /**
   * The links, other than `except`, that are in use and reach the system (and component, unless 0): looked up by
   * sender, 256 at the most for a system with no component given.
   *
   * @param system the system id
   * @param component the component id (0: any)
   * @param now ms since 1970
   * @param except the link left out (-1: none)
   * @returns the link ids
   */
  private reaching(system: number, component: number, now: number, except: number): number[] {
    const out: number[] = []
    if (component !== 0) {
      this.collect(system * 256 + component, now, except, out)
    } else {
      for (let c = 0; c < 256; c++) {
        this.collect(system * 256 + c, now, except, out)
      }
    }

    return out
  }

  /**
   * Adds the links that reach `source` to `out`.
   *
   * @param source system * 256 + component
   * @param now ms since 1970
   * @param except the link left out
   * @param out the link ids so far
   */
  private collect(source: number, now: number, except: number, out: number[]): void {
    const ids = (this.index.get(source) ?? []).filter(id => this.routable(id, source, now, except))
    for (const id of ids) {
      if (!out.includes(id)) {
        out.push(id)
      }
    }
  }

  /**
   * Whether link `id` is a route to `source`: in use, not `except`, and heard from lately.
   *
   * @param id the link
   * @param source system * 256 + component
   * @param now ms since 1970
   * @param except the link left out
   * @returns true when it is
   */
  private routable(id: number, source: number, now: number, except: number): boolean {
    const l = this.links[id]!
    const at = l.heard.get(source) ?? -Infinity

    return id !== except && l.usable() && now - at <= this.routeTtlMs
  }

  /**
   * Forgets the frames older than `dedupeMs`, and the oldest beyond 4096.
   *
   * @param now ms since 1970
   */
  private forget(now: number): void {
    const old: string[] = []
    for (const [key, seen] of this.recent) {
      if (now - seen.at < this.dedupeMs) {
        break
      }
      old.push(key)
    }

    for (const key of old) {
      this.recent.delete(key)
    }
    this.cap()
  }

  /** Forgets the oldest frames beyond `RECENT`. */
  private cap(): void {
    for (let first = this.recent.keys().next(); this.recent.size > RECENT && !first.done; first = this.recent.keys().next()) {
      this.recent.delete(first.value)
    }
  }

  /**
   * The target system and component a frame is addressed to, from its message's target_system and target_component
   * fields.
   *
   * @param frame the frame
   * @returns where it goes; 0 and 0 for a broadcast, or a message without them
   */
  private addressee(frame: Uint8Array): Addressee {
    const p = parsed(new MavLinkPacketParser(), frame)

    return p === null ? NONE : this.targetOf(p)
  }

  /**
   * The target system and component of a packet.
   *
   * @param p the packet
   * @returns where it goes
   */
  private targetOf(p: MavLinkPacket): Addressee {
    const info = this.registry.get(p.header.msgid)
    if (info === null) {
      return NONE
    }
    const system = targetField(info, p.payload, 'target_system')

    return system === 0 ? NONE : { system, component: targetField(info, p.payload, 'target_component') }
  }

  /**
   * Writes a frame to the links `ids` together. Resolves true as soon as one takes it (the others go on in the
   * background), and false when they have all settled without one, or `writeTimeoutMs` has passed: a link whose write
   * never settles does not hold the caller up, and cannot stop the caller from trying other links.
   *
   * The frame is good for `writeTimeoutMs`: a link that has not got to it by then, because it is still busy with a write
   * that has not finished, never writes it. So a frame the caller was told failed (or has sent another way) is not sent
   * late. A link still outstanding when the time is up is stuck and marked failed, so the next writes don't wait on it;
   * it is used again when it next delivers a frame.
   *
   * @param ids the links
   * @param frame the frame
   * @returns whether one took it
   */
  private sendToAny(ids: number[], frame: Uint8Array): Promise<boolean> {
    if (ids.length === 0) {
      return Promise.resolve(false)
    }

    return new Promise(resolve => {
      const deadline = Date.now() + this.writeTimeoutMs
      const race = new Race(ids.length, resolve)
      race.timer = setTimeout(() => {
        race.decide(false)
        this.failStuck(ids, race.settled)
      }, this.writeTimeoutMs)

      for (const id of ids) {
        void this.attempt(this.links[id]!, frame, deadline, race)
      }
    })
  }

  /**
   * Marks the links whose write has not settled in time as failed.
   *
   * @param ids the links written to
   * @param settled the ones whose write settled
   */
  private failStuck(ids: number[], settled: number[]): void {
    for (const id of ids.filter(i => !settled.includes(i))) {
      this.links[id]!.failed = true
    }
  }

  /**
   * Writes a frame to a link and says how it went.
   *
   * @param link the link
   * @param frame the frame
   * @param deadline ms since 1970
   * @param race told the link's id and whether it took the frame
   */
  private async attempt(link: Link, frame: Uint8Array, deadline: number, race: Race): Promise<void> {
    const taken = await this.sendTo(link, frame, deadline)
    race.settle(link.id, taken)
  }

  /**
   * Takes the link's turn to write, waiting behind whoever holds it.
   *
   * @param link the link
   */
  private async acquire(link: Link): Promise<void> {
    if (!link.busy) {
      link.busy = true

      return
    }
    await new Promise<boolean>(resolve => {
      link.waiters.push(resolve)
    })
  }

  /**
   * Hands the link's turn to the one that has waited longest, or frees it.
   *
   * @param link the link
   */
  private release(link: Link): void {
    const next = link.waiters.shift()
    if (next === undefined) {
      link.busy = false
    } else {
      next(true)
    }
  }

  /**
   * Writes a frame to a link, after those before it. A link that does not take it is marked failed. The frame is not
   * written at all if, when its turn comes, `deadline` (ms since 1970) has passed, the link has failed or the router is
   * closed: a write that waited behind a stuck one must not send an old frame the moment the link frees up.
   *
   * @param link the link
   * @param frame the frame
   * @param deadline ms since 1970
   * @returns whether the link took it
   */
  private async sendTo(link: Link, frame: Uint8Array, deadline: number): Promise<boolean> {
    if (link.busy && link.waiters.length >= this.maxWaitingWrites) {
      // A write on this link has stalled and others are queued behind it: not one more.
      link.skipped += 1

      return false
    }
    await this.acquire(link)
    const taken = this.expiredFor(link, deadline) ? false : await this.writeTo(link, frame)
    this.release(link)

    return taken
  }

  /**
   * Whether a write whose turn has come is not to be sent (counted as expired).
   *
   * @param link the link
   * @param deadline ms since 1970
   * @returns true when it is too late, the link has failed or the router is closed
   */
  private expiredFor(link: Link, deadline: number): boolean {
    if (this.closed || link.failed || Date.now() >= deadline) {
      link.expired += 1

      return true
    }

    return false
  }

  /**
   * Writes a frame to a link.
   *
   * @param link the link
   * @param frame the frame
   * @returns whether it took it (a link that does not is marked failed)
   */
  private async writeTo(link: Link, frame: Uint8Array): Promise<boolean> {
    try {
      await link.stream.write(frame)

      return true
    } catch {
      link.writeErrors += 1
      link.failed = true

      return false
    }
  }
}
