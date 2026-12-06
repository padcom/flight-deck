// The logs of the simulated autopilot, as an ArduPilot serves them over the MAVLink log protocol (see logprotocol.ts in
// @flight-deck/vehicle for the behaviour it follows and where it is in the ArduPilot source): the log files are the
// vehicle's file system's `/logs/NNNNNNNN.BIN` (the same files MAVLink FTP serves), ids are their order from 1 (the
// oldest), and
//  - every request is ignored while the vehicle is armed, and while another transfer runs on the link;
//  - nothing is sent without a heartbeat from the ground station in the last 3 seconds (`heartbeatRule`, on by
//    default);
//  - a list is one LOG_ENTRY for each log (one with id 0 and no logs when there are none), a transfer is LOG_DATA of 90
//    bytes, the last one short (none when the size is a multiple of 90), paced a few dozen packets at a time, never all
//    at once;
//  - LOG_ERASE erases all the logs, with no answer; LOG_REQUEST_END stops a transfer.
// Faults for tests: `loss` (percent of LOG_ENTRY / LOG_DATA dropped on their way out, from a seeded sequence),
// `stallAfter` (a transfer stops after that many packets, as a link that did not drain), `dropOnce` (the one LOG_DATA
// at that offset is not sent the first time), `silent` (nothing is answered), `corrupt` (the data of every packet is
// flipped: the log arrives, and is not the log).
// `simulatedLog` makes a valid DataFlash log (with the encoder the tests use) of any length.
import {
  Heartbeat, LogData, LogEntry, LogErase, LogRequestData, LogRequestEnd, LogRequestList, type MavLinkConnection,
  type MavLinkData, type Received,
} from '@flight-deck/mavlink'
import { DfEncoder } from '@flight-deck/vehicle'

/** The bytes of one LOG_DATA. */
const LOG_DATA_BYTES = 90

/**
 * The next number of the seeded sequence (an LCG of 31 bits; `Math.imul` keeps the product exact).
 *
 * @param x the number before
 * @returns the next one
 */
function nextRandom(x: number): number {
  return (Math.imul(x, 1103515245) + 12345) & 0x7FFFFFFF
}

/**
 * An angle (degrees, -18 .. 18) from a number of the sequence.
 *
 * @param x the number
 * @returns the angle
 */
function angleOf(x: number): number {
  return ((x >> 8) % 3600) / 100 - 18
}

/**
 * A valid DataFlash log: banner, a MODE, and `rows` ATT messages (roll and pitch from a seeded sequence), about 19
 * bytes each.
 *
 * @param rows how many ATT messages
 * @param seed the seed of the sequence
 * @returns the log
 */
export function simulatedLog(rows: number, seed = 1): Uint8Array {
  const e = new DfEncoder()
  e.define(59, 'MSG', 'QZ', 'TimeUS,Message')
  e.define(72, 'ATT', 'Qff', 'TimeUS,Roll,Pitch')
  e.define(73, 'MODE', 'QMBB', 'TimeUS,Mode,ModeNum,Rsn')
  e.add(59, [1000, 0], ['', 'ArduCopter V4.5.7 (simulated)'])
  e.add(73, [2000, 0, 0, 0], ['', '', '', ''])
  let x = seed
  for (let i = 0; i < rows; i++) {
    x = nextRandom(x)
    const roll = angleOf(x)
    x = nextRandom(x)
    const pitch = angleOf(x)
    e.add(72, [10000 + i * 100000, roll, pitch], ['', '', ''])
  }

  return e.bytes()
}

/**
 * Whether a path is a log's: `/logs/NNNNNNNN.BIN`.
 *
 * @param path the path
 * @returns true for a log
 */
function isLogPath(path: string): boolean {
  return path.startsWith('/logs/') && path.endsWith('.BIN') && path.length === 18
}

/**
 * The ids a listing gives: `start` to `endId` clamped to the logs there are, or the one entry 0 of no logs.
 *
 * @param count how many logs there are
 * @param start the first id asked for
 * @param endId the last id asked for
 * @returns the first and the last id
 */
function rangeOf(count: number, start: number, endId: number): [number, number] {
  return count === 0 ? [0, 0] : [Math.max(start, 1), Math.min(endId, count)]
}

/** The transfer that runs: which log, where it is, how much is left. */
class Sending {
  /** How many LOG_DATA it sent. */
  packets = 0

  /**
   * A transfer.
   *
   * @param id the log
   * @param bytes its bytes
   * @param offset where it is
   * @param remaining how much is left
   */
  constructor(readonly id: number, readonly bytes: Uint8Array, public offset: number, public remaining: number) {}
}

/** The requests of the log protocol. */
type LogRequest = LogRequestList | LogRequestData | LogErase | LogRequestEnd

/** A request's class and what the vehicle does with one. */
type RequestHandler = [abstract new (...args: never[]) => MavLinkData, (m: LogRequest) => void]

/** What the log protocol of the simulated autopilot works with (Pikoc's five constructor parameters). */
export interface SimLogsOptions {
  /** The vehicle's connection. */
  conn: MavLinkConnection
  /** The vehicle's files, by path (the logs are `/logs/NNNNNNNN.BIN`). */
  files: Map<string, Uint8Array>
  /** The time (UTC, s) of each file, by path. */
  times: Map<string, number>
  /** Whether the vehicle is armed. */
  armed: () => boolean
  /** Whether a message to `system` / `component` is for this vehicle. */
  forMe: (system: number, component: number) => boolean
}

/** The log protocol of the simulated autopilot. */
export class SimLogs {
  /** The vehicle's connection. */
  readonly conn: MavLinkConnection
  /** The vehicle's files, by path. */
  readonly files: Map<string, Uint8Array>
  /** The time of each file, by path. */
  readonly times: Map<string, number>
  /** Whether the vehicle is armed. */
  readonly armed: () => boolean
  /** Whether a message to `system` / `component` is for this vehicle. */
  readonly forMe: (system: number, component: number) => boolean
  /** Whether it answers at all (the same switch as a vehicle without logging). */
  enabled = true
  /** Ignore requests unless a heartbeat of a ground station came in the last 3 s, as ArduPilot does. */
  heartbeatRule = true
  /** Percent of LOG_ENTRY / LOG_DATA dropped on their way out. */
  loss = 0
  /** A transfer stops after that many packets (0: never). */
  stallAfter = 0
  /** The one LOG_DATA at this offset is not sent the first time (-1: none). */
  dropOnce = -1
  /** Nothing is answered. */
  silent = false
  /** The data of every packet is flipped. */
  corrupt = false
  /** How many LOG_DATA go out at a time. */
  perPump = 40
  /** How often they go out (ms): a transfer takes time. */
  pumpMs = 5
  /** What was asked, one line each ("list 1-65535", "data id=1 ofs=0 count=...", "erase", "end"). */
  readonly log: string[] = []
  /** How many LOG_DATA were sent (those lost included). */
  sentData = 0
  /** How many LOG_ENTRY were sent (those lost included). */
  sentEntries = 0
  /** How many requests were dropped because of a transfer. */
  busyDrops = 0
  private sending: Sending | null = null
  private timer: ReturnType<typeof setInterval> | undefined = undefined
  private lastHeartbeat = 0
  private seed = 777
  private readonly requests: RequestHandler[] = [
    [LogRequestList, m => this.list((m as LogRequestList).start, (m as LogRequestList).end)],
    [LogRequestData, m => this.data((m as LogRequestData).id, (m as LogRequestData).ofs, (m as LogRequestData).count)],
    [LogErase, () => this.erase()],
    [LogRequestEnd, () => this.requestEnd()],
  ]

  /**
   * The log protocol of a simulated vehicle.
   *
   * @param options the connection, the files and their times, and the vehicle's state
   */
  constructor(options: SimLogsOptions) {
    this.conn = options.conn
    this.files = options.files
    this.times = options.times
    this.armed = options.armed
    this.forMe = options.forMe
  }

  /** Notes the heartbeat of a ground station (any sender that is not the vehicle itself). */
  heard(): void {
    this.lastHeartbeat = Date.now()
  }

  /** Stops pumping (the simulator stops). */
  stop(): void {
    clearInterval(this.timer)
    this.timer = undefined
    this.sending = null
  }

  /**
   * The paths of the logs, oldest first: id 1 is the first.
   *
   * @returns the paths
   */
  paths(): string[] {
    return [...this.files.keys()].filter(isLogPath).sort()
  }

  /**
   * Handles one message.
   *
   * @param r the message
   * @returns whether it was one of the log protocol's
   */
  handle(r: Received): boolean {
    const m = r.message
    if (m instanceof Heartbeat) {
      this.heartbeat(r)

      return false
    }
    const handler = this.requests.find(([type]) => m instanceof type)
    if (handler === undefined) {
      return false
    }
    const request = m as LogRequest
    if (this.forMe(request.targetSystem, request.targetComponent)) {
      handler[1](request)
    }

    return true
  }

  /**
   * Whether the vehicle is armed.
   *
   * @returns true when armed
   */
  private isArmed(): boolean {
    return this.armed()
  }

  /**
   * A heartbeat: one from a ground station (system id not 0) is noted.
   *
   * @param r the heartbeat
   */
  private heartbeat(r: Received): void {
    if (r.packet.header.sysid !== 0) {
      this.heard()
    }
  }

  /**
   * The next number of the seeded sequence of losses.
   *
   * @param n the bound
   * @returns 0 .. n - 1
   */
  private random(n: number): number {
    this.seed = nextRandom(this.seed)

    return (this.seed >> 8) % n
  }

  /**
   * Whether the packet that goes out now is lost (`loss`).
   *
   * @returns true when lost
   */
  private lost(): boolean {
    return this.loss > 0 && this.random(100) < this.loss
  }

  /**
   * Whether the vehicle answers nothing now: it is not enabled, silent or armed.
   *
   * @returns true when it does not answer
   */
  private refusing(): boolean {
    return !this.enabled || this.silent || this.isArmed()
  }

  /**
   * Whether a request is to be ignored: it is not enabled, silent, armed, or there is no heartbeat.
   *
   * @returns true when ignored
   */
  private ignored(): boolean {
    return this.refusing() || (this.heartbeatRule && Date.now() - this.lastHeartbeat > 3000)
  }

  /**
   * Whether a request that begins something is not answered: it is ignored, or a transfer runs (counted in
   * `busyDrops`).
   *
   * @returns true when not answered
   */
  private blocked(): boolean {
    if (this.ignored()) {
      return true
    }
    if (this.sending !== null) {
      this.busyDrops += 1

      return true
    }

    return false
  }

  /**
   * The bytes of a file (none when it is not there).
   *
   * @param path the path
   * @returns its bytes
   */
  private bytesOf(path: string): Uint8Array {
    return this.files.get(path) ?? new Uint8Array(0)
  }

  /**
   * A listing: one LOG_ENTRY for each log from `start` to `endId` (clamped as ArduPilot does), or the one entry of no
   * logs.
   *
   * @param start the first id asked for
   * @param endId the last id asked for
   */
  private list(start: number, endId: number): void {
    this.log.push(`list ${start}-${endId}`)

    if (this.blocked()) {
      return
    }
    const found = this.paths()
    const [first, last] = rangeOf(found.length, start, endId)
    for (let id = first; id <= last; id++) {
      this.entry(id, found, last)
    }
  }

  /**
   * Sends one LOG_ENTRY (unless it is lost).
   *
   * @param id the log (0: the entry of no logs)
   * @param found the paths of the logs
   * @param last the last id of the listing
   */
  private entry(id: number, found: string[], last: number): void {
    const e = new LogEntry()
    e.id = id
    e.numLogs = found.length
    e.lastLogNum = last
    this.describe(e, found[id - 1])
    this.sentEntries += 1

    if (!this.lost()) {
      void this.conn.send(e)
    }
  }

  /**
   * Fills in the size and the time of a log's entry.
   *
   * @param e the entry
   * @param path the log's path (none for the entry of no logs)
   */
  private describe(e: LogEntry, path: string | undefined): void {
    if (path !== undefined) {
      e.size = this.bytesOf(path).length
      e.timeUtc = this.times.get(path) ?? 0
    }
  }

  /**
   * A request for data: begins a transfer (dropped while one runs, and for an id that is not a log: that ends any
   * transfer).
   *
   * @param id the log
   * @param ofs where to begin
   * @param count how many bytes
   */
  private data(id: number, ofs: number, count: number): void {
    this.log.push(`data id=${id} ofs=${ofs} count=${count}`)

    if (this.blocked()) {
      return
    }
    const path = this.paths()[id - 1]
    if (id < 1 || path === undefined) {
      this.end()

      return
    }
    const bytes = this.bytesOf(path)
    const remaining = Math.min(count, Math.max(bytes.length - ofs, 0))
    this.sending = new Sending(id, bytes, ofs, remaining)
    clearInterval(this.timer)
    this.timer = setInterval(() => this.pump(), this.pumpMs)
    this.pump()
  }

  /** Sends the next packets of the transfer: at most `perPump`; the transfer ends with a short packet or when nothing is left. */
  private pump(): void {
    const s = this.sending
    if (s !== null) {
      this.pumpSome(s)
    }
  }

  /**
   * Sends at most `perPump` packets of a transfer. Armed (or the heartbeat is gone) while it sends: it stops sending,
   * and the transfer stays where it is.
   *
   * @param s the transfer
   */
  private pumpSome(s: Sending): void {
    for (let i = 0; i < this.perPump && this.sending !== null && this.canSend(s); i++) {
      this.sendOne(s)
    }
  }

  /**
   * Whether the next packet of a transfer may go out now.
   *
   * @param s the transfer
   * @returns false when the request would be ignored now, or the transfer stalls (`stallAfter`)
   */
  private canSend(s: Sending): boolean {
    return !this.ignored() && !this.isArmed() && !(this.stallAfter > 0 && s.packets >= this.stallAfter)
  }

  /**
   * One byte of a packet: the log's, 0 past what the packet carries.
   *
   * @param s the transfer
   * @param i the place in the packet
   * @param n how many bytes the packet carries
   * @returns the byte
   */
  private byteAt(s: Sending, i: number, n: number): number {
    return i < n ? s.bytes[s.offset + i] ?? 0 : 0
  }

  /**
   * The 90 bytes of a packet (flipped when `corrupt`).
   *
   * @param s the transfer
   * @param n how many bytes the packet carries
   * @returns the bytes
   */
  private payload(s: Sending, n: number): number[] {
    const out: number[] = []
    for (let i = 0; i < LOG_DATA_BYTES; i++) {
      const b = this.byteAt(s, i, n)
      out.push(this.corrupt && i < n ? b ^ 0x55 : b)
    }

    return out
  }

  /**
   * Sends the next packet of a transfer, and ends it after a short one or when nothing is left.
   *
   * @param s the transfer
   */
  private sendOne(s: Sending): void {
    const n = Math.min(s.remaining, LOG_DATA_BYTES)
    const p = new LogData()
    p.id = s.id
    p.ofs = s.offset
    p.count = n
    p.data = this.payload(s, n)
    this.sentData += 1
    s.packets += 1

    this.deliver(s, p)
    s.offset += n
    s.remaining -= n

    if (n < LOG_DATA_BYTES || s.remaining === 0) {
      this.end()
    }
  }

  /**
   * Sends a packet, unless `dropOnce` drops it or it is lost.
   *
   * @param s the transfer
   * @param p the packet
   */
  private deliver(s: Sending, p: LogData): void {
    if (!this.takeDrop(s) && !this.lost()) {
      void this.conn.send(p)
    }
  }

  /**
   * Whether the packet that goes out now is the one `dropOnce` drops (it drops it once).
   *
   * @param s the transfer
   * @returns true when dropped
   */
  private takeDrop(s: Sending): boolean {
    const dropped = this.dropOnce >= 0 && s.offset === this.dropOnce
    if (dropped) {
      this.dropOnce = -1
    }

    return dropped
  }

  /** Erases all the logs (not answered; ignored while armed). */
  private erase(): void {
    this.log.push('erase')

    if (this.ignored()) {
      return
    }
    for (const path of this.paths()) {
      this.files.delete(path)
      this.times.delete(path)
    }
  }

  /** LOG_REQUEST_END: ends the transfer that runs. */
  private requestEnd(): void {
    this.log.push('end')
    this.end()
  }

  /** Ends the transfer that runs. */
  private end(): void {
    this.sending = null
    clearInterval(this.timer)
    this.timer = undefined
  }
}
