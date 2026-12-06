// The MAVLink log protocol (LOG_REQUEST_LIST / LOG_ENTRY, LOG_REQUEST_DATA / LOG_DATA, LOG_ERASE, LOG_REQUEST_END): how
// a flight log is listed, downloaded and erased where MAVLink FTP is not there (a small board, `BRD_OPTIONS` bit 1) or
// fails. It is slower than FTP (90 bytes in a packet) and weaker: there is NO CRC to check a log against, so a download
// by this protocol is checked by its size only and is never `verified`; and erasing is ALL the logs at once, there is no
// way to erase one.
//
// What an ArduPilot does (libraries/AP_Logger/AP_Logger_MAVLinkLogTransfer.cpp, ArduPilot master), which this client is
// built to:
//  - every request is ignored while the vehicle is armed (it says "Disarm for log download", lines 40-46) and while
//    another transfer runs on the link (a request for data while one is sending is dropped, 111-120; a listing request
//    too, 72-75);
//  - it sends only while it has had a heartbeat from the ground station in the last 3 seconds (lines 270 and 307): the
//    client sends one with every operation, and one a second during it;
//  - the list: ids run 1 to `num_logs`; LOG_REQUEST_LIST gives `start` and `end` (0 and 0xFFFF for all; start under 1 is
//    1, end over the count is the count, 89-94); with no logs it sends ONE LOG_ENTRY with id 0 and num_logs 0 (82-85);
//    every LOG_ENTRY says `num_logs`, `last_log_num` (the last it will send), the time (0 when it has none) and the size
//    ("may be approximate");
//  - the data: LOG_REQUEST_DATA(id, ofs, count) is answered with LOG_DATA of at most 90 bytes each, from `ofs`, up to
//    `count` bytes or the end of the log (144-152, 316-345); a packet with fewer than 90 bytes is the end of the log; a
//    log whose size is a multiple of 90 has NO short packet (the transfer just ends), so the size of the listing is what
//    says where it ends; an id that is not a log cancels the transfer with no answer (128-133);
//  - LOG_REQUEST_END stops a transfer (174-190); LOG_ERASE erases all logs and is not answered (163-169).
// Packets are lost, so gaps are filled: a round asks for the rest from the first byte missing, after a LOG_REQUEST_END (a
// transfer that was left running would drop the new request).
import {
  Crc32, Heartbeat, LogData, LogEntry, LogErase, LogRequestData, LogRequestEnd, LogRequestList, MavAutopilot, MavType, delay,
  type MavLinkConnection, type MavLinkData, type Received,
} from '@flight-deck/mavlink'
import { type Target, from } from './operations'

/** The most bytes a LOG_DATA carries. */
export const LOG_DATA_BYTES = 90

/**
 * How far past the first byte missing a packet may be and be kept (bytes): a vehicle that streams a whole log past a lost
 * packet fills this and no more; the rest is asked for again from the front. Also bounds the memory of a download.
 */
const AHEAD_BYTES = 1_048_576

/** The largest offset or size the protocol can say (its fields are 32 bits). */
const MAX_U32 = 0xFFFFFFFF

/**
 * Why an operation failed: `LOG_ABORTED` (cancelled), `LOG_TIMEOUT` (nothing came), `LOG_PROTOCOL` (the vehicle
 * contradicts itself, or cannot be reached), `LOG_SIZE` (the log is not the size that was expected), `LOG_SINK` (the sink
 * failed), `LOG_CALLBACK`, `LOG_BAD_ID`, `LOG_RANGE` (an offset or size past 32 bits), `LOG_VETOED` (the callback of
 * `erase` said no).
 */
export class LogProtocolError extends Error {
  /**
   * An error.
   *
   * @param code what went wrong
   * @param message what happened
   */
  constructor(readonly code: string, message: string) {
    super(message)
    this.name = 'LogProtocolError'
  }
}

/** A log on the vehicle, as a LOG_ENTRY says. */
export class LogInfo {
  /**
   * A log.
   *
   * @param id the log's id: 1 to the number of logs
   * @param size its size in bytes (may be approximate while it is being written)
   * @param timeUtc when it began, seconds since 1970; 0 when the vehicle has no time
   */
  constructor(readonly id: number, readonly size: number, readonly timeUtc: number) {}
}

/** A download, and how it went. `verified` is always false: the protocol has no CRC. */
export interface LogProtocolDownload {
  /** The size of the log now in the sink (bytes). */
  size: number
  /** Where this download began: the bytes the sink held before it. */
  resumedFrom: number
  /** The CRC-32 of the whole log (see `Crc32`), computed here over the bytes written. */
  crc: number
  /** Always false. */
  verified: false
  /** Why the log is not verified. */
  crcError: string
  /** How many requests for data were made. */
  rounds: number
  /** How many LOG_DATA arrived (duplicates included). */
  packets: number
  /** How long it took (ms). */
  elapsedMs: number
}

/** Why a download by this protocol is never verified. */
const NO_CRC = 'the MAVLink log protocol has no CRC to check a log against: its size is all that was checked'

/** Where the bytes of a log go, in order (the same shape as `FileSink` of the FTP download). */
export interface LogSink {
  /**
   * Takes the next bytes of the log.
   *
   * @param bytes the bytes
   * @returns when they are taken
   */
  write(bytes: Uint8Array): Promise<void>
}

/** How a log protocol client works. */
export interface LogProtocolOptions {
  /** How long to wait for the first answer to a request (default 1000 ms). */
  timeoutMs?: number
  /** How many times to ask again when nothing came (default 3). */
  retries?: number
  /** How long without anything new ends a transfer (default 300 ms). */
  silenceMs?: number
  /** Cancels the operation that is running: it fails with `LOG_ABORTED`. */
  signal?: AbortSignal | null
}

/**
 * Waits `ms` (a timer that cannot fail here).
 *
 * @param ms how long
 */
async function pause(ms: number): Promise<void> {
  try {
    await delay(ms)
  } catch {
    // no signal: it does not fail
  }
}

/**
 * A value brought into range.
 *
 * @param v the value
 * @param lo the least
 * @param hi the greatest
 * @returns the value
 */
function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), hi)
}

/**
 * The message of what was thrown.
 *
 * @param error what was thrown
 * @returns its message
 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** What has arrived of a log: its packets by offset, and where it ends. */
class Arrived {
  /** The packets by offset. */
  readonly chunks = new Map<number, Uint8Array>()
  /** How many LOG_DATA arrived. */
  packets = 0
  /** The top of the farthest packet. */
  top = 0
  /** When something new last arrived (ms since 1970). */
  lastNew = 0
  /**
   * Whether this request's transfer is over (a short packet, the end that was expected, or the window ahead of the front
   * is full).
   */
  over = false
  /** How many bytes of the log are in order in the sink (the front): what is below it is a duplicate. */
  front = 0
  /** What the request that runs asked for: from this byte. */
  reqFrom = 0
  /** To that one (-1: no end asked for). */
  reqEnd = -1
  /** Set when the vehicle sent what a vehicle does not (`LOG_PROTOCOL`); the download throws it. */
  failure: LogProtocolError | null = null

  /**
   * A download's arrivals.
   *
   * @param id the log
   * @param target the vehicle
   * @param end where the log ends: the size expected, or the end of a short packet (-1 until known)
   */
  constructor(readonly id: number, readonly target: Target, public end: number) {}

  /**
   * Remembers that the vehicle sent what it must not.
   *
   * @param why what it sent
   */
  private refuse(why: string): void {
    this.failure ??= new LogProtocolError('LOG_PROTOCOL', `log ${this.id}: the vehicle sent ${why}`)
  }

  /**
   * Takes a message, if it is a LOG_DATA of this log from this vehicle.
   *
   * @param r a message
   */
  take(r: Received): void {
    const m = this.dataOf(r)
    if (m === null) {
      return
    }
    this.packets += 1

    if (this.admissible(m.ofs, m.count)) {
      this.keep(m)
    }
  }

  /**
   * The message, if it is a LOG_DATA of this log from this vehicle.
   *
   * @param r a message
   * @returns the LOG_DATA, or null
   */
  private dataOf(r: Received): LogData | null {
    const m = r.message

    return m instanceof LogData && m.id === this.id && from(r, this.target) ? m : null
  }

  /**
   * Whether a packet is taken: not too big, not a duplicate (already in the sink, or a packet of an earlier request), in
   * what was asked for, and within the window ahead of what is missing.
   *
   * @param ofs where it is
   * @param n how many bytes it carries
   * @returns true when it is
   */
  private admissible(ofs: number, n: number): boolean {
    if (this.tooBig(ofs, n) || ofs < this.front) {
      return false
    }

    return !this.outsideRequest(ofs, n) && this.withinWindow(ofs, n)
  }

  /**
   * Whether a packet carries more than a LOG_DATA can (refused).
   *
   * @param ofs where it is
   * @param n how many bytes it says it carries
   * @returns true when it does
   */
  private tooBig(ofs: number, n: number): boolean {
    if (n > LOG_DATA_BYTES) {
      this.refuse(`a LOG_DATA of ${n} bytes (90 at most) at ${ofs}`)

      return true
    }

    return false
  }

  /**
   * Whether a packet is outside what was asked for (refused).
   *
   * @param ofs where it is
   * @param n how many bytes it carries
   * @returns true when it is
   */
  private outsideRequest(ofs: number, n: number): boolean {
    if (this.reqEnd >= 0 && ofs + n > this.reqEnd) {
      this.refuse(`a LOG_DATA at ${ofs} of ${n} bytes, outside the ${this.reqFrom}-${this.reqEnd} that was asked for`)

      return true
    }

    return false
  }

  /**
   * Whether a packet is within the window ahead of what is missing; one that is not is not kept, and the round is over
   * (it is asked for again from the front).
   *
   * @param ofs where it is
   * @param n how many bytes it carries
   * @returns true when it is
   */
  private withinWindow(ofs: number, n: number): boolean {
    if (ofs + n > this.front + AHEAD_BYTES) {
      this.over = true

      return false
    }

    return true
  }

  /**
   * Keeps a packet: a short one is the end of the log (or of what is there), even with no bytes.
   *
   * @param m the LOG_DATA
   */
  private keep(m: LogData): void {
    const { ofs, count: n } = m
    if (n < LOG_DATA_BYTES) {
      this.endAt(ofs + n)
    }
    if (n > 0 && !this.chunks.has(ofs)) {
      this.store(ofs, Uint8Array.from(m.data.slice(0, n)), n)
    }
  }

  /**
   * Notes that the log ends at `at` (the nearer of two ends), and that the transfer is over.
   *
   * @param at where
   */
  private endAt(at: number): void {
    if (this.end < 0 || at < this.end) {
      this.end = at
    }
    this.over = true
  }

  /**
   * Stores the bytes of a packet.
   *
   * @param ofs where
   * @param data what the packet carries
   * @param n how many bytes it says it carries
   */
  private store(ofs: number, data: Uint8Array, n: number): void {
    const bytes = new Uint8Array(n)
    bytes.set(data)
    this.chunks.set(ofs, bytes)
    this.lastNew = Date.now()
    this.top = Math.max(this.top, ofs + n)
  }
}

/** What a flow writes to and tells. */
interface FlowParts {
  /** Where the log goes. */
  sink: LogSink
  /** The CRC of what the sink holds. */
  crc: Crc32
  /** Told how far the log has come in order. */
  progress: (bytes: number, total: number) => void
  /** The size expected, or -1. */
  expected: number
  /** How many bytes of the log the sink holds. */
  front: number
}

/** A download as it flows into the sink: what is written, the CRC of it, where the front is, and the progress callback. */
class Flow {
  /** Where the log goes. */
  readonly sink: LogSink
  /** The CRC of what the sink holds. */
  readonly crc: Crc32
  /** Told how far the log has come in order. */
  readonly progress: (bytes: number, total: number) => void
  /** The size expected, or -1. */
  readonly expected: number
  /** How many bytes of the log the sink holds: the log in order up to here. */
  front: number

  /**
   * A flow.
   *
   * @param a what has arrived
   * @param parts the sink, the CRC, the progress callback, the size expected and the front
   */
  constructor(readonly a: Arrived, parts: FlowParts) {
    this.sink = parts.sink
    this.crc = parts.crc
    this.progress = parts.progress
    this.expected = parts.expected
    this.front = parts.front
    a.front = parts.front
  }

  /** Writes every packet that is next in order, and lets it go; tells the progress. */
  async flush(): Promise<void> {
    const at = await this.writeInOrder()
    if (at !== this.front) {
      this.front = at
      this.a.front = at
      this.tell(at)
    }
  }

  /**
   * Writes the packets that are next in order.
   *
   * @returns where the log in order ends now
   */
  private async writeInOrder(): Promise<number> {
    let at = this.front
    for (let c = this.a.chunks.get(at); c !== undefined; c = this.a.chunks.get(at)) {
      // eslint-disable-next-line no-await-in-loop -- one packet after the other
      await this.write(c)
      this.a.chunks.delete(at)
      at += c.length
    }

    return at
  }

  /**
   * Writes bytes to the sink and into the CRC.
   *
   * @param c the bytes
   */
  private async write(c: Uint8Array): Promise<void> {
    try {
      await this.sink.write(c)
    } catch (error) {
      throw new LogProtocolError('LOG_SINK', `writing the log: ${messageOf(error)}`)
    }
    this.crc.update(c)
  }

  /**
   * Tells the progress.
   *
   * @param at how far the log has come
   */
  private tell(at: number): void {
    try {
      this.progress(at, this.expected >= 0 ? this.expected : this.a.end)
    } catch (error) {
      throw new LogProtocolError('LOG_CALLBACK', `the progress callback failed: ${messageOf(error)}`)
    }
  }
}

/** What has arrived of the list. */
class Listing {
  /** The entries by id. */
  readonly got = new Map<number, LogInfo>()
  /** The last id the vehicle will send (-1 until an entry came). */
  last = -1
  /** How many logs it has (-1 until an entry came). */
  count = -1
  /** When an entry last came (ms since 1970). */
  lastNew = 0

  /**
   * Takes a message, if it is a LOG_ENTRY from this vehicle.
   *
   * @param r a message
   * @param target the vehicle
   */
  take(r: Received, target: Target): void {
    const m = r.message
    if (!(m instanceof LogEntry) || !from(r, target)) {
      return
    }
    this.count = m.numLogs
    this.last = m.lastLogNum
    this.lastNew = Date.now()
    this.keep(m)
  }

  /**
   * Keeps an entry of a log (id 0 is a vehicle that has none).
   *
   * @param m the LOG_ENTRY
   */
  private keep(m: LogEntry): void {
    if (m.id >= 1 && !this.got.has(m.id)) {
      this.got.set(m.id, new LogInfo(m.id, m.size, m.timeUtc))
    }
  }

  /**
   * The first id from 1 to the last that has not arrived.
   *
   * @returns the id, or -1
   */
  firstMissing(): number {
    for (let i = 1; i <= this.last; i++) {
      if (!this.got.has(i)) {
        return i
      }
    }

    return -1
  }

  /**
   * Whether the list is whole: an entry came, and nothing from 1 to the last is missing (a vehicle with no logs says so
   * in one entry).
   *
   * @returns true when it is
   */
  whole(): boolean {
    return this.last >= 0 && this.firstMissing() < 0
  }
}

/** How `LogProtocolClient.download` downloads. */
export interface LogDownloadOptions {
  /** The bytes the sink holds already (default 0). */
  startAt?: number
  /** The CRC-32 of the first `startAt` bytes (default 0). */
  crcAtStart?: number
  /**
   * The size the listing gave: the log ends there (a log whose size is a multiple of 90 has no packet that says so), and
   * one that ends elsewhere is `LOG_SIZE`; -1 (the default) trusts the short packet at the end of the log.
   */
  expectedSize?: number
  /** Told how far the log has come in order (default: nothing). */
  progress?: (bytes: number, total: number) => void
  /** The most the whole download may take (default 0: none). */
  deadlineMs?: number
}

/**
 * Checks that a log can be asked for.
 *
 * @param id the log
 * @param startAt where the download begins
 */
function checkId(id: number, startAt: number): void {
  if (id < 1 || id > 65535 || startAt < 0) {
    throw new LogProtocolError('LOG_BAD_ID', `log ${id} from ${startAt}: not a log of the vehicle`)
  }
}

/**
 * Checks that the offsets and sizes fit the protocol's 32 bits.
 *
 * @param id the log
 * @param startAt where the download begins
 * @param expectedSize the size expected
 */
function checkRange(id: number, startAt: number, expectedSize: number): void {
  if (startAt > MAX_U32 || expectedSize > MAX_U32) {
    const text = `log ${id} from ${startAt}, ${expectedSize} bytes: the protocol's offsets and sizes are 32 bits`
    throw new LogProtocolError('LOG_RANGE', text)
  }
}

/**
 * Checks the size of the log at the end.
 *
 * @param id the log
 * @param front the bytes in the sink
 * @param expectedSize the size expected, or -1
 */
function checkSize(id: number, front: number, expectedSize: number): void {
  if (expectedSize >= 0 && front !== expectedSize) {
    throw new LogProtocolError('LOG_SIZE', `log ${id} has ${front} bytes, not the ${expectedSize} that were expected`)
  }
}

/**
 * Whether the packets that arrived reach the end of the log, with nothing missing in between.
 *
 * @param a what has arrived
 * @param start where the log is in order
 * @returns true when they do
 */
function reachedEnd(a: Arrived, start: number): boolean {
  if (a.end < 0) {
    return false
  }
  let at = start
  for (let c = a.chunks.get(at); c !== undefined && at < a.end; c = a.chunks.get(at)) {
    at += c.length
  }

  return at >= a.end
}

/**
 * Whether the log is whole: the end is known and the front is there.
 *
 * @param a what has arrived
 * @param front the front
 * @returns true when it is
 */
function finished(a: Arrived, front: number): boolean {
  return a.end >= 0 && front >= a.end
}

/**
 * Throws what the vehicle sent that it must not.
 *
 * @param a what has arrived
 */
function checkFailure(a: Arrived): void {
  if (a.failure !== null) {
    throw a.failure
  }
}

/**
 * Asks the veto callback; what it throws is `LOG_CALLBACK`.
 *
 * @param veto the callback
 * @param logs the logs
 * @returns whether not to erase
 */
function askVeto(veto: (logs: LogInfo[]) => boolean, logs: LogInfo[]): boolean {
  try {
    return veto(logs)
  } catch (error) {
    throw new LogProtocolError('LOG_CALLBACK', `the erase check failed: ${messageOf(error)}`)
  }
}

/** A client for the log protocol of one vehicle: one operation at a time. `conn.run()` must be running. */
export class LogProtocolClient {
  /** How long to wait for the first answer to a request (ms). */
  readonly timeoutMs: number
  /** How many times to ask again when nothing came. */
  readonly retries: number
  /** How long without anything new ends a transfer (ms). */
  readonly silenceMs: number
  /** Cancels the operation that is running. */
  readonly signal: AbortSignal | null
  private heartbeatAt = 0

  /**
   * A client.
   *
   * @param conn the connection
   * @param target the vehicle
   * @param options how it works
   */
  constructor(readonly conn: MavLinkConnection, readonly target: Target, options: LogProtocolOptions = {}) {
    const o = { timeoutMs: 1000, retries: 3, silenceMs: 300, signal: null, ...options }
    this.timeoutMs = clamp(o.timeoutMs, 1, 3_600_000)
    this.retries = clamp(o.retries, 0, 100)
    this.silenceMs = clamp(o.silenceMs, 1, 3_600_000)
    this.signal = o.signal
  }

  /**
   * Whether the client's signal has aborted.
   *
   * @returns true when it has
   */
  aborted(): boolean {
    return this.signal?.aborted ?? false
  }

  /**
   * Sends the ground station's heartbeat when a second has passed since the last (the vehicle sends nothing without one
   * in 3 s).
   */
  private async beat(): Promise<void> {
    const now = Date.now()
    if (now - this.heartbeatAt < 1000) {
      return
    }
    this.heartbeatAt = now
    const h = new Heartbeat()
    h.type = MavType.GCS
    h.autopilot = MavAutopilot.INVALID
    h.mavlinkVersion = 3
    await this.sent(h)
  }

  /**
   * Sends a message; a link that fails is `LOG_PROTOCOL`.
   *
   * @param m the message
   */
  private async sent(m: MavLinkData): Promise<void> {
    try {
      await this.conn.send(m)
    } catch (error) {
      throw new LogProtocolError('LOG_PROTOCOL', `could not send (${messageOf(error)})`)
    }
  }

  /** Stops a transfer that may be running on the vehicle (no answer). */
  async end(): Promise<void> {
    const m = new LogRequestEnd()
    m.targetSystem = this.target.system
    m.targetComponent = this.target.component
    await this.sent(m)
  }

  /**
   * The logs on the vehicle, in order of their ids; none when it has none. An entry that did not arrive is asked for
   * again, up to `retries` times.
   *
   * @returns the logs
   */
  async list(): Promise<LogInfo[]> {
    const l = new Listing()
    const id = this.conn.on(r => l.take(r, this.target))
    try {
      await this.asking(l)
    } finally {
      this.conn.off(id)
    }

    return [...l.got.keys()].filter(i => i <= l.last).sort((a, b) => a - b).map(i => l.got.get(i)!)
  }

  /**
   * Asks for the list, and again for what is missing, until every entry from 1 to the last is here, or the tries are used.
   *
   * @param l the list so far
   */
  private async asking(l: Listing): Promise<void> {
    for (let tries = 0; !l.whole(); tries++) {
      if (this.aborted()) {
        throw new LogProtocolError('LOG_ABORTED', 'listing the logs: cancelled')
      }
      if (tries > this.retries) {
        const text = `the vehicle's list of logs is not whole after ${tries} requests (${l.got.size} of ${l.last})`
        throw new LogProtocolError('LOG_TIMEOUT', text)
      }
      // eslint-disable-next-line no-await-in-loop -- one request after the other
      await this.askList(l)
    }
  }

  /**
   * One request for the list, from the first entry missing, and the wait for what comes.
   *
   * @param l the list so far
   */
  private async askList(l: Listing): Promise<void> {
    await this.beat()
    await this.request(Math.max(l.firstMissing(), 0), 0xFFFF)
    await this.hear(l)
  }

  /**
   * How long to wait for an entry: the first one is given `timeoutMs`, the others `silenceMs`.
   *
   * @param l the list so far
   * @returns the time (ms)
   */
  private patience(l: Listing): number {
    return l.got.size === 0 && l.last < 0 ? this.timeoutMs : this.silenceMs
  }

  /**
   * Waits for entries: until the list is whole, or nothing new has come for `silenceMs` (the first one is given
   * `timeoutMs`).
   *
   * @param l the list so far
   */
  private async hear(l: Listing): Promise<void> {
    l.lastNew = Date.now()

    while (!this.aborted() && !l.whole() && Date.now() - l.lastNew < this.patience(l)) {
      // eslint-disable-next-line no-await-in-loop -- one look after the other
      await pause(5)
      // eslint-disable-next-line no-await-in-loop -- one look after the other
      await this.beat()
    }
  }

  /**
   * Sends LOG_REQUEST_LIST.
   *
   * @param start the first id
   * @param endId the last id
   */
  private async request(start: number, endId: number): Promise<void> {
    const m = new LogRequestList()
    m.targetSystem = this.target.system
    m.targetComponent = this.target.component
    m.start = start
    m.end = endId
    await this.sent(m)
  }

  /**
   * Downloads log `id` into `sink`, in order, from the byte `startAt` on (the bytes the sink holds already).
   * `expectedSize` is the size the listing gave: the log ends there (a log whose size is a multiple of 90 has no packet
   * that says so), and one that ends elsewhere is `LOG_SIZE`; -1 trusts the short packet at the end of the log.
   * `crcAtStart` is the CRC-32 of the first `startAt` bytes. `progress(bytes, total)` is told how far the log has come in
   * order. `deadlineMs` bounds the whole download (0: none).
   *
   * @param id the log
   * @param sink where it goes
   * @param options where to start, what to expect, and what to tell
   * @returns the download
   */
  async download(id: number, sink: LogSink, options: LogDownloadOptions = {}): Promise<LogProtocolDownload> {
    const o = { startAt: 0, crcAtStart: 0, expectedSize: -1, progress: (): void => undefined, deadlineMs: 0, ...options }
    const started = Date.now()
    checkId(id, o.startAt)
    checkRange(id, o.startAt, o.expectedSize)
    const a = new Arrived(id, this.target, o.expectedSize)
    const crc = new Crc32(o.crcAtStart)
    const flow = new Flow(a, { sink, crc, progress: o.progress, expected: o.expectedSize, front: o.startAt })
    const counts = { rounds: 0 }
    await this.listening(flow, counts, o.deadlineMs > 0 ? started + o.deadlineMs : 0)
    checkSize(id, flow.front, o.expectedSize)
    const elapsedMs = Date.now() - started

    const { rounds } = counts

    const { packets } = a

    return {
      size: flow.front, resumedFrom: o.startAt, crc: crc.crc, verified: false, crcError: NO_CRC, rounds, packets, elapsedMs,
    }
  }

  /**
   * Runs the rounds of a download with its listener on; stops the transfer on the vehicle whatever ends them.
   *
   * @param f the flow
   * @param counts the count of rounds
   * @param counts.rounds how many requests for data were made
   * @param deadline when the download must be done (ms since 1970; 0: never)
   */
  private async listening(f: Flow, counts: { rounds: number }, deadline: number): Promise<void> {
    const hear = this.conn.on(r => f.a.take(r))
    try {
      await this.rounds(f, counts, deadline)
    } catch (error) {
      this.conn.off(hear)
      await this.endQuietly()

      if (error instanceof LogProtocolError) {
        throw error
      }
      throw new LogProtocolError('LOG_PROTOCOL', `downloading log ${f.a.id}: ${messageOf(error)}`)
    }
    this.conn.off(hear)
    await this.end()
  }

  /** Stops a transfer, never failing. */
  private async endQuietly(): Promise<void> {
    try {
      await this.end()
    } catch {
      // the link is gone: the transfer stops with it
    }
  }

  /**
   * Checks a download before a round: a cancel, the time run out.
   *
   * @param f the flow
   * @param deadline when the download must be done (ms since 1970; 0: never)
   */
  private checkRound(f: Flow, deadline: number): void {
    if (this.aborted()) {
      throw new LogProtocolError('LOG_ABORTED', `log ${f.a.id}: cancelled`)
    }
    if (deadline > 0 && Date.now() >= deadline) {
      throw new LogProtocolError('LOG_TIMEOUT', `log ${f.a.id} is not whole after the time given for it (${f.front} bytes)`)
    }
  }

  /**
   * Rounds of a request from the first byte missing and the wait for what comes, until the log is whole.
   *
   * @param f the flow
   * @param counts the count of rounds
   * @param counts.rounds how many requests for data were made
   * @param deadline when the download must be done (ms since 1970; 0: never)
   */
  private async rounds(f: Flow, counts: { rounds: number }, deadline: number): Promise<void> {
    let stalls = 0
    while (!finished(f.a, f.front)) {
      this.checkRound(f, deadline)
      const before = f.front
      // eslint-disable-next-line no-await-in-loop -- one round after the other
      await this.transfer(f)
      checkFailure(f.a)
      counts.rounds += 1
      // eslint-disable-next-line no-await-in-loop -- one round after the other
      await f.flush()
      stalls = f.front === before ? stalls + 1 : 0

      if (stalls > this.retries) {
        throw new LogProtocolError('LOG_TIMEOUT', `no progress downloading log ${f.a.id} at ${f.front} after ${stalls} requests`)
      }
    }
  }

  /**
   * Asks for the rest of the log from the front and waits until the transfer is over (a short packet, the end that was
   * expected, or silence), then stops it on the vehicle, so that the next request is not dropped.
   *
   * @param f the flow
   */
  private async transfer(f: Flow): Promise<void> {
    await this.beat()
    const start = f.front
    const began = await this.requestData(f)
    await this.waitTransfer(f, start, began)
    await this.end()
  }

  /**
   * Sends LOG_REQUEST_DATA for the rest of the log from the front.
   *
   * @param f the flow
   * @returns when it was sent (ms since 1970)
   */
  private async requestData(f: Flow): Promise<number> {
    const { a, front: start, expected } = f
    const count = expected > start ? expected - start : MAX_U32
    const m = new LogRequestData()
    m.targetSystem = this.target.system
    m.targetComponent = this.target.component
    m.id = a.id
    m.ofs = start
    m.count = count
    a.reqFrom = start
    a.reqEnd = count < MAX_U32 ? start + count : -1
    a.over = false
    a.lastNew = Date.now()
    const began = a.lastNew
    await this.sent(m)

    return began
  }

  /**
   * Whether a transfer goes on: no cancel, not over, no failure, the end not reached.
   *
   * @param f the flow
   * @returns true while it does
   */
  private transferGoesOn(f: Flow): boolean {
    return !this.aborted() && !f.a.over && f.a.failure === null && !reachedEnd(f.a, f.front)
  }

  /**
   * How long a transfer may be silent: the first answer is given `timeoutMs`, the rest `silenceMs`.
   *
   * @param a what has arrived
   * @param start where the request began
   * @param began when it was sent
   * @returns the time (ms)
   */
  private transferPatience(a: Arrived, start: number, began: number): number {
    return a.top <= start && a.lastNew === began ? this.timeoutMs : this.silenceMs
  }

  /**
   * Waits until the transfer is over, or nothing new came for its patience. What has come in order goes to the sink
   * while the rest is coming (and the progress is told, and a cancel is seen).
   *
   * @param f the flow
   * @param start where the request began
   * @param began when it was sent
   */
  private async waitTransfer(f: Flow, start: number, began: number): Promise<void> {
    while (this.transferGoesOn(f) && Date.now() - f.a.lastNew < this.transferPatience(f.a, start, began)) {
      // eslint-disable-next-line no-await-in-loop -- one look after the other
      await pause(2)
      // eslint-disable-next-line no-await-in-loop -- one look after the other
      await this.beat()
      // eslint-disable-next-line no-await-in-loop -- one look after the other
      await f.flush()
    }
  }

  /**
   * Erases ALL the logs on the vehicle (the protocol has no way to erase one; the vehicle does not answer, and ignores it
   * while it is armed), and lists again. `veto` is told the list of logs before anything is sent, and says whether NOT to
   * erase (true): then nothing is sent and the call fails with `LOG_VETOED`, so that a caller can refuse while a log on
   * the list is not safe somewhere else.
   *
   * @param veto says whether not to erase
   * @returns how many logs the vehicle still has: 0 when the erase took
   */
  async erase(veto: (logs: LogInfo[]) => boolean = () => false): Promise<number> {
    const logs = await this.list()
    if (askVeto(veto, logs)) {
      throw new LogProtocolError('LOG_VETOED', `erasing ${logs.length} logs was vetoed`)
    }
    await this.beat()
    const m = new LogErase()
    m.targetSystem = this.target.system
    m.targetComponent = this.target.component
    await this.sent(m)

    return this.remaining()
  }

  /**
   * How many logs are left after an erase: the erase takes a moment on a card, so the vehicle is asked until it says
   * none, a few times.
   *
   * @returns the count (-1 when it was never asked)
   */
  private async remaining(): Promise<number> {
    let left = -1
    for (let i = 0; i <= this.retries; i++) {
      // eslint-disable-next-line no-await-in-loop -- one look after the other
      await pause(this.timeoutMs / 4)
      // eslint-disable-next-line no-await-in-loop -- one look after the other
      left = (await this.list()).length

      if (left === 0 || this.aborted()) {
        break
      }
    }

    return left
  }
}
