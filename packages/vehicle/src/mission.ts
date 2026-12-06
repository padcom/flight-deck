// The mission protocol, as a ground station speaks it (ArduPilot: GCS_MAVLink/MissionItemProtocol*.cpp; the MAVLink
// "Mission Protocol" service): missions, geofences and rally points, told apart by their MAV_MISSION_TYPE.
//  - UPLOAD: MISSION_COUNT, then the vehicle asks for each item (ArduPilot with the OLD MISSION_REQUEST(seq), whatever the
//    ground station sent; the new MISSION_REQUEST_INT is taken too) and is answered with MISSION_ITEM_INT(seq); after the
//    last one the vehicle ends it with MISSION_ACK (ACCEPTED, or the reason it was not). The ground station sends only the
//    INT messages (the vehicle warns about the old float ones). A request is answered BY ITS SEQ, whatever the order and
//    however often it comes; ArduPilot answers an item that is not the one it asked for (a second answer to a repeated
//    request) with an ACK of INVALID_SEQUENCE and goes on, which is not an end.
//  - DOWNLOAD: MISSION_REQUEST_LIST, MISSION_COUNT, MISSION_REQUEST_INT(seq) for each item, MISSION_ITEM_INT, and the
//    ground station ends it with MISSION_ACK (ACCEPTED).
//  - CLEAR: MISSION_CLEAR_ALL (with the type), answered with MISSION_ACK. One type at a time: ArduPilot has no answer for
//    the type 255 (ALL; GCS_Common.cpp: UNSUPPORTED), so each type is cleared by its own call. A clear goes through
//    AP_Mission::clear(), which REFUSES (ERROR) while the vehicle is armed and its mission is running.
//  - AN UPLOAD IS NOT A CLEAR, AND IT HAS NO ROLLBACK. The vehicle takes the count, TRUNCATES its mission to it AT ONCE
//    (AP_Mission::truncate: no guard, also while armed and the mission is running) and writes each item as it arrives. So
//    an upload to a vehicle that is flying its mission overwrites the LIVE mission from the first message on, and one that
//    fails half way (a refusal, a timeout, a lost link) leaves a MIXTURE of the old and the new items, with the new count.
//    After any failed upload the caller must read the mission back, or clear it, or upload it again, before anything flies
//    it. For the same reason `upload` refuses an EMPTY list (a count of 0 is a truncation to nothing that no guard stops,
//    where a clear is refused for a running mission): use `clear`.
//  - THE HOME POSITION: for the MISSION type ArduPilot's item 0 is HOME and the count includes it. Nothing here adds or
//    strips it: the items are what is on the wire, the caller decides (fence and rally have no home).
//  - WHAT IS SENT AGAIN, and what is not. An upload that goes quiet is waited for `retries` more times; before the
//    vehicle's first request the count is sent again each time (the vehicle takes a repeated count as a restart and
//    answers by seq). After the first request the client only waits: the vehicle asks again by itself for an item that
//    did not reach it, and what it was not asked for is not sent. A CLEAR is sent ONCE and never again: a lost ack leaves
//    it unknown whether the vehicle cleared, and the answer is a `TIMEOUT` that says so (read the mission to know).
//    Nothing is sent after a cancel.
//  - ONE TRANSFER AT A TIME per type (a second one throws BUSY before it sends anything: the vehicle answers a transfer
//    started during another with DENIED, and a library that sent it could break the first).
//  - Nothing is decided from the vehicle's state: the vehicle accepts an upload also when it is armed. The CALLER decides
//    whether it may.
import {
  MavCmd, MavLinkError, MavMissionResult, MavMissionType, MissionAck, MissionClearAll, MissionCount, MissionCurrent,
  MissionItemInt, MissionItemReached, MissionRequest, MissionRequestInt, MissionRequestList, MissionSetCurrent, delay,
  type MavLinkConnection, type MavLinkData, type Received,
} from '@flight-deck/mavlink'
import { CommandCall, type CommandPosition, type Target, from } from './operations'

/** The most items one transfer carries (MISSION_COUNT's count is a uint16). */
export const MISSION_MAX_COUNT = 65535

/**
 * The most items a download accepts unless `MissionOptions.maxItems` says otherwise (what a vehicle says it has is only
 * believed up to here).
 */
export const MISSION_DEFAULT_MAX_ITEMS = 2000

/** One item as it is on the wire (MISSION_ITEM_INT). Its place in the list is its seq. */
export class MissionEntry {
  /** MAV_FRAME. */
  frame: number
  /** Param 1 (a float32 on the wire). */
  param1 = 0
  /** Param 2. */
  param2 = 0
  /** Param 3. */
  param3 = 0
  /** Param 4. */
  param4 = 0
  /** Latitude in degrees times 1e7 (or what the command takes). */
  x: number
  /** Longitude in degrees times 1e7. */
  y: number
  /** Altitude in metres (in the frame). */
  z: number
  /** 1 when the vehicle goes on to the next item by itself (the usual). */
  autocontinue = 1
  /** 1 for the item the vehicle is on (what a download says; it is not a part of what an item IS, `sameItem` leaves it out). */
  current = 0

  /**
   * An item (Pikoc's five parameters, with the frame and the place gathered as a `CommandPosition`).
   *
   * @param command the MAV_CMD
   * @param position the MAV_FRAME, x, y and z
   */
  constructor(public command: number, position: CommandPosition) {
    this.frame = position.frame
    this.x = position.x
    this.y = position.y
    this.z = position.z
  }
}

/**
 * Whether two floats are the same as the float32 that travels (a NaN is the same as a NaN).
 *
 * @param a one
 * @param b the other
 * @returns true when the same
 */
function sameFloat(a: number, b: number): boolean {
  return Math.fround(a) === Math.fround(b) || (Number.isNaN(a) && Number.isNaN(b))
}

/**
 * Whether two items are the same on the wire: every field but `current` (the vehicle sets that one itself). Parameters
 * are compared as the floats that travel, and a NaN is the same as a NaN.
 *
 * @param a one item
 * @param b the other
 * @returns true when the same
 */
export function sameItem(a: MissionEntry, b: MissionEntry): boolean {
  const ints = (['command', 'frame', 'x', 'y', 'autocontinue'] as const).every(k => a[k] === b[k])
  const floats = (['param1', 'param2', 'param3', 'param4', 'z'] as const).every(k => sameFloat(a[k], b[k]))

  return ints && floats
}

/**
 * The index of the first item of `a` that differs from the one of `b` at the same place (or that one list lacks).
 *
 * @param a one list
 * @param b the other
 * @returns the index, or -1 when they are the same
 */
export function firstDifference(a: MissionEntry[], b: MissionEntry[]): number {
  const n = Math.min(a.length, b.length)
  const i = a.slice(0, n).findIndex((item, k) => !sameItem(item, b[k]!))
  if (i >= 0) {
    return i
  }

  return a.length === b.length ? -1 : n
}

/**
 * A mission transfer that did not go. `code`: `TIMEOUT`, `ABORTED`, `BUSY` (a transfer of this type is on),
 * `INVALID_VALUE` (an item that cannot be sent: nothing was), `PROTOCOL` (the vehicle did something the protocol does
 * not do), `TOO_MANY` (a count above `maxItems`), or the name of the MAV_MISSION_RESULT the vehicle answered with
 * (`NO_SPACE`, `DENIED`, `ERROR`, `INVALID_SEQUENCE` ...), then `result` is its number; otherwise -1.
 */
export class MissionError extends MavLinkError {
  /**
   * An error.
   *
   * @param code what went wrong
   * @param message what happened
   * @param result the vehicle's MAV_MISSION_RESULT, or -1
   */
  constructor(code: string, message: string, readonly result = -1) {
    super(code, message)
    this.name = 'MissionError'
  }
}

/** How the mission client waits and retries. */
export interface MissionOptions {
  /** How long to wait for the vehicle's next message before the last one is sent again (default 1500 ms). */
  timeoutMs?: number
  /** How many times the last message is sent again, in a row (default 3). */
  retries?: number
  /** How long a whole transfer may take (default 120000 ms). */
  overallMs?: number
  /** The most items a download takes (default `MISSION_DEFAULT_MAX_ITEMS`). */
  maxItems?: number
  /** Cancels what is going on: it fails with an `ABORTED` MissionError. */
  signal?: AbortSignal | null
}

/**
 * The name of a MAV_MISSION_RESULT.
 *
 * @param result the result
 * @returns its name, or `RESULT_<n>`
 */
export function missionResultName(result: number): string {
  return MavMissionResult.nameOf(result) ?? `RESULT_${result}`
}

/**
 * The name of a mission type, in lower case.
 *
 * @param type the MAV_MISSION_TYPE
 * @returns the name
 */
function typeName(type: number): string {
  return (MavMissionType.nameOf(type) ?? 'mission').toLowerCase()
}

/**
 * Throws an `ABORTED` MissionError when the signal has aborted.
 *
 * @param signal the signal
 * @param what what is cancelled
 */
function checkAborted(signal: AbortSignal | null, what: string): void {
  if (signal?.aborted) {
    throw new MissionError('ABORTED', `${what}: cancelled`)
  }
}

/**
 * Throws a `TIMEOUT` MissionError when the deadline has passed.
 *
 * @param deadline ms since 1970
 * @param what what took too long
 */
function checkDeadline(deadline: number, what: string): void {
  if (Date.now() > deadline) {
    throw new MissionError('TIMEOUT', `${what} took too long`)
  }
}

/**
 * Whether a wait is over: its time is up, or it was cancelled.
 *
 * @param until when the time is up (ms since 1970)
 * @param signal cancels it
 * @returns true when over
 */
function over(until: number, signal: AbortSignal | null): boolean {
  return Date.now() >= until || signal?.aborted === true
}

/** The messages a transfer listens to; each carries a `missionType`. */
const TRANSFER_MESSAGES = [MissionRequestInt, MissionRequest, MissionItemInt, MissionCount, MissionAck]

/** What a transfer of one type listens to: the vehicle's requests, items, counts and acks of that type, in order. */
class Inbox {
  private readonly listener: number
  private readonly queue: Received[] = []
  private head = 0

  /**
   * Starts listening.
   *
   * @param conn the connection
   * @param target the vehicle
   * @param type the MAV_MISSION_TYPE
   */
  constructor(private readonly conn: MavLinkConnection, private readonly target: Target, private readonly type: number) {
    this.listener = conn.on(r => this.take(r))
  }

  /**
   * Queues a message of this transfer.
   *
   * @param r a message
   */
  private take(r: Received): void {
    const m = r.message
    const mine = TRANSFER_MESSAGES.some(kind => m instanceof kind) && (m as MissionAck).missionType === this.type
    if (mine && from(r, this.target)) {
      this.queue.push(r)
    }
  }

  /**
   * The next message.
   *
   * @param timeoutMs how long to wait
   * @param signal ends the wait early
   * @returns the message, or null after `timeoutMs` of none (or as soon as `signal` aborts)
   */
  async next(timeoutMs: number, signal: AbortSignal | null): Promise<Received | null> {
    const until = Date.now() + timeoutMs
    while (this.head >= this.queue.length) {
      if (over(until, signal)) {
        return null
      }
      // eslint-disable-next-line no-await-in-loop -- one look after the other
      await delay(2)
    }

    return this.queue[this.head++]!
  }

  /** Stops listening. */
  close(): void {
    this.conn.off(this.listener)
  }
}

/**
 * The seq a vehicle asks for in a MISSION_REQUEST_INT or in the old MISSION_REQUEST (ArduPilot asks for the items of an
 * upload with the old one, whatever the ground station sends).
 *
 * @param m the message
 * @returns the seq, or -1 for any other message
 */
function requestedSeq(m: MavLinkData | null): number {
  return m instanceof MissionRequestInt || m instanceof MissionRequest ? m.seq : -1
}

/**
 * The item a MISSION_ITEM_INT carries.
 *
 * @param m the message
 * @returns the item
 */
function itemFrom(m: MissionItemInt): MissionEntry {
  const item = new MissionEntry(m.command, { frame: m.frame, x: m.x, y: m.y, z: m.z })
  item.param1 = m.param1
  item.param2 = m.param2
  item.param3 = m.param3
  item.param4 = m.param4
  item.autocontinue = m.autocontinue
  item.current = m.current

  return item
}

/**
 * Throws unless the type is 0 (mission), 1 (fence) or 2 (rally).
 *
 * @param type the MAV_MISSION_TYPE
 */
function checkType(type: number): void {
  if (type < 0 || type > 2) {
    throw new MissionError('INVALID_VALUE', `mission type ${type} is not 0 (mission), 1 (fence) or 2 (rally)`)
  }
}

/**
 * Whether `v` is outside `lo` to `hi`.
 *
 * @param v the value
 * @param lo the least
 * @param hi the most
 * @returns true when outside
 */
function outside(v: number, lo: number, hi: number): boolean {
  return v < lo || v > hi
}

/** MAV_FRAMEs whose x and y are a latitude and a longitude in degrees times 1e7. */
const GLOBAL_FRAMES = new Set([0, 3, 5, 6, 10, 11])

/**
 * Whether `v` is a number a vehicle can be told (not NaN, not infinite, as the float32 that travels).
 *
 * @param v the value
 * @returns true when finite
 */
function finite(v: number): boolean {
  return Number.isFinite(Math.fround(v))
}

/**
 * The parameters each command lets be NaN, as bits (bit 0 is param1 ... bit 3 is param4); every other NaN is refused by
 * the vehicle (INVALID_PARAMn), and an infinity everywhere (AP_Mission::sanity_check_params, `nan_mask`): param4, the
 * yaw, "no change", of NAV_WAYPOINT (16), NAV_LOITER_UNLIM (17), NAV_LAND (21), NAV_TAKEOFF (22) and NAV_VTOL_TAKEOFF
 * (84); param3 and 4 of NAV_VTOL_LAND (85); param2, 3 and 4 of NAV_ARC_WAYPOINT (36). QGroundControl plans have a NaN yaw.
 */
const NAN_ALLOWED = new Map([[16, 8], [17, 8], [21, 8], [22, 8], [84, 8], [36, 14], [85, 12]])

/**
 * Which of the four parameters (1 to 4) the vehicle would refuse: an infinity, or a NaN where `NAN_ALLOWED` does not say so.
 *
 * @param it the item
 * @returns the parameter, 0 when none
 */
function badParameter(it: MissionEntry): number {
  const allowed = NAN_ALLOWED.get(it.command) ?? 0
  const bad = (v: number, k: number): boolean => (Number.isNaN(v) ? (allowed & (1 << k)) === 0 : !finite(v))

  return [it.param1, it.param2, it.param3, it.param4].findIndex(bad) + 1
}

/**
 * Whether x or y does not fit 32 bits.
 *
 * @param it the item
 * @returns true when one does not
 */
function beyond32Bits(it: MissionEntry): boolean {
  return outside(it.x, -(2 ** 31), 2 ** 31 - 1) || outside(it.y, -(2 ** 31), 2 ** 31 - 1)
}

/**
 * Whether the item is in a frame whose x and y are a latitude and a longitude, and they are off the globe.
 *
 * @param it the item
 * @returns true when off the globe
 */
function offTheGlobe(it: MissionEntry): boolean {
  return GLOBAL_FRAMES.has(it.frame) && (outside(it.x, -900000000, 900000000) || outside(it.y, -1800000000, 1800000000))
}

/**
 * What is wrong with an item.
 *
 * @param it the item
 * @returns why it cannot go, or undefined when it can
 */
function whyBad(it: MissionEntry): string | undefined {
  const bad = badParameter(it)
  const checks: [boolean, string][] = [
    [outside(it.command, 0, 65535), `command ${it.command} is not 0 to 65535`],
    [outside(it.frame, 0, 255), `frame ${it.frame} is not 0 to 255`],
    [outside(it.autocontinue, 0, 255), 'autocontinue is not 0 to 255'],
    // ArduPilot does not store an item of the mission whose `current` is 2 or 3 (a guided go-to, a change of altitude:
    // GCS_Common.cpp:987-1012): a vehicle flying its mission is told to fly there NOW, and the item is dropped from the
    // mission. So `current` is 0 or 1 here.
    [
      outside(it.current, 0, 1),
      `current ${it.current} is not 0 or 1 (2 and 3 are orders to a flying vehicle, not mission items)`,
    ],
    [beyond32Bits(it), 'x or y does not fit 32 bits'],
    [bad > 0, `param${bad} is an infinity, or a NaN that the vehicle refuses for command ${it.command}`],
    [!finite(it.z), 'the altitude is NaN or infinite'],
    [
      offTheGlobe(it),
      `latitude ${it.x} or longitude ${it.y} (degrees times 1e7) is off the globe`,
    ],
  ]

  return checks.find(([fails]) => fails)?.[1]
}

/**
 * Throws, before anything is sent (not even the count: the vehicle truncates its mission at the count), for an item that
 * cannot go on the wire or that no vehicle should be given: a number that does not fit its field, a NaN or an infinity
 * in a parameter or the altitude, a place off the globe (in a frame whose x and y are one).
 *
 * @param items the items
 */
function checkItems(items: MissionEntry[]): void {
  if (items.length === 0) {
    throw new MissionError(
      'INVALID_VALUE',
      'an empty upload would truncate the mission to nothing, without the guard of a clear: use clear',
    )
  }
  if (items.length > MISSION_MAX_COUNT) {
    throw new MissionError('INVALID_VALUE', `${items.length} items are more than ${MISSION_MAX_COUNT}`)
  }
  items.forEach((it, i) => {
    const why = whyBad(it)
    if (why !== undefined) {
      throw new MissionError('INVALID_VALUE', `item ${i}: ${why}`)
    }
  })
}

/**
 * Throws unless `seq` can be an item's number.
 *
 * @param seq the seq
 */
function checkSeq(seq: number): void {
  if (outside(seq, 0, MISSION_MAX_COUNT)) {
    throw new MissionError('INVALID_VALUE', `item ${seq} is not 0 to ${MISSION_MAX_COUNT}`)
  }
}

/**
 * Throws the vehicle's refusal when `m` is a MISSION_ACK that is not ACCEPTED.
 *
 * @param m the message
 * @param text what the refusal ended
 */
function checkRefusal(m: MavLinkData | null, text: string): void {
  if (m instanceof MissionAck && m.type !== MavMissionResult.ACCEPTED) {
    throw new MissionError(missionResultName(m.type), `${text}: ${missionResultName(m.type)}`, m.type)
  }
}

/**
 * Whether an error is a `TIMEOUT` MavLinkError.
 *
 * @param error the error
 * @returns true when it is
 */
function isTimeout(error: unknown): boolean {
  return error instanceof MavLinkError && error.code === 'TIMEOUT'
}

/**
 * Whether a message is the target's MISSION_CURRENT for `seq`.
 *
 * @param r the message
 * @param target the vehicle
 * @param seq the item
 * @returns true when it is
 */
function isCurrent(r: Received, target: Target, seq: number): boolean {
  return r.message instanceof MissionCurrent && from(r, target) && r.message.seq === seq
}

/** How an upload is going. */
interface Upload {
  /** The items. */
  items: MissionEntry[]
  /** The MAV_MISSION_TYPE. */
  type: number
  /** The seq of the last item sent (-1: none yet). */
  lastSent: number
  /** How many items went over (the highest asked for, plus one). */
  done: number
  /** Whether the vehicle has asked for the last item. */
  reachedEnd: boolean
  /** How many waits in a row nothing came. */
  silent: number
}

/** A request of a download, asked again when it is not answered. */
interface Asking<T> {
  /** When the whole transfer must be done (ms since 1970). */
  deadline: number
  /**
   * The request.
   *
   * @returns the message
   */
  request: () => MavLinkData
  /**
   * The error when the vehicle stays quiet.
   *
   * @returns the error
   */
  quiet: () => MissionError
  /**
   * What a message answers (it throws for a refusal).
   *
   * @returns the answer, or null when the message is not one
   */
  take: (m: MavLinkData | null) => T | null
}

/**
 * Whether an ACK ends an upload: ACCEPTED after the last item is the end; INVALID_SEQUENCE is not (ArduPilot answers an
 * item that is not the one it asked for, a second answer to a request it repeated, that way, and goes on asking: a
 * transfer that really ended goes quiet and times out); anything else is the vehicle's refusal.
 *
 * @param u the upload
 * @param m the ack
 * @returns true when the upload is done
 */
function uploadAcked(u: Upload, m: MissionAck): boolean {
  if (m.type === MavMissionResult.ACCEPTED) {
    if (u.reachedEnd) {
      return true
    }
    throw new MissionError('PROTOCOL', `the vehicle accepted the mission after ${u.done} of ${u.items.length} items`)
  }
  if (m.type !== MavMissionResult.INVALID_SEQUENCE) {
    checkRefusal(m, `the vehicle did not accept the ${typeName(u.type)}`)
  }

  return false
}

/** The mission protocol of one vehicle. `conn.run()` must be running. */
export class MissionClient {
  private readonly timeoutMs: number
  private readonly retries: number
  private readonly overallMs: number
  private readonly maxItems: number
  private readonly signal: AbortSignal | null
  private readonly working = new Map<number, boolean>()
  /**
   * Called with how many items went over (up) or arrived (down) and how many there are, every time one more does (set it
   * before the call). A callback that throws ends the transfer with that error.
   *
   * @returns nothing (what it returns is ignored)
   */
  progress: (done: number, total: number) => void = () => undefined

  /**
   * A client.
   *
   * @param conn the connection
   * @param target the vehicle
   * @param options how to wait and retry
   */
  constructor(private readonly conn: MavLinkConnection, private readonly target: Target, options: MissionOptions = {}) {
    const o = { timeoutMs: 1500, retries: 3, overallMs: 120000, maxItems: MISSION_DEFAULT_MAX_ITEMS, signal: null, ...options }
    this.timeoutMs = o.timeoutMs
    this.retries = o.retries
    this.overallMs = o.overallMs
    this.maxItems = o.maxItems
    this.signal = o.signal
  }

  /**
   * Sends `items` as the whole of the `type` (0 mission, 1 fence, 2 rally). Done when the vehicle acknowledged it as
   * ACCEPTED; otherwise a `MissionError` (see there). **The vehicle truncates its mission to the count at once and
   * overwrites it item by item, with no rollback, also while it flies it: after a failure, a `TIMEOUT` included, what it
   * holds is a MIXTURE (see the top of the file): read it back, clear it or send it again before it flies.** An empty list
   * is an `INVALID_VALUE` error (nothing is sent): use `clear`.
   *
   * @param items the items
   * @param type the MAV_MISSION_TYPE
   */
  async upload(items: MissionEntry[], type: number = MavMissionType.MISSION): Promise<void> {
    checkType(type)
    checkItems(items)
    await this.transfer(type, inbox => this.sendItems(inbox, items, type))
  }

  /**
   * The whole of the `type` as the vehicle has it, in the order of its seq, `current` set on the one it is on; ended with
   * the ack the vehicle waits for. A count above `maxItems` is a `TOO_MANY` error (nothing is asked for).
   *
   * @param type the MAV_MISSION_TYPE
   * @returns the items
   */
  download(type: number = MavMissionType.MISSION): Promise<MissionEntry[]> {
    checkType(type)

    return this.transfer(type, inbox => this.receiveItems(inbox, type))
  }

  /**
   * Clears the `type` (0, 1 or 2; one at a time: ArduPilot does not know 255): MISSION_CLEAR_ALL SENT ONCE. Done on
   * ACCEPTED, a `MissionError` of the vehicle's answer otherwise (ArduPilot refuses with ERROR when the vehicle is armed
   * and its mission is running). Without an answer: a `TIMEOUT` that says that it is NOT KNOWN whether the vehicle cleared.
   *
   * @param type the MAV_MISSION_TYPE
   */
  async clear(type: number = MavMissionType.MISSION): Promise<void> {
    checkType(type)
    await this.transfer(type, inbox => this.clearOnce(inbox, type))
  }

  /**
   * MAV_RESULT of MAV_CMD_DO_SET_MISSION_CURRENT: the vehicle goes on from item `seq` (`reset` also sets the mission's
   * state back, so a finished one runs again). It is the command that has an answer; for a vehicle that does not know it
   * (UNSUPPORTED) there is `setCurrentMessage`. SENT ONCE, never again, like everything that moves a vehicle: a vehicle in
   * AUTO flies to that item, so a command sent again after a lost ack would send it back (and with `reset` start a
   * finished mission over). Without an answer it is a `TIMEOUT` MissionError: it is NOT KNOWN what the vehicle is flying
   * to (MISSION_CURRENT says).
   *
   * @param seq the item
   * @param reset whether to set the mission's state back
   * @returns the MAV_RESULT
   */
  async setCurrent(seq: number, reset = false): Promise<number> {
    checkSeq(seq)
    const call = new CommandCall(this.conn, this.target, { timeoutMs: this.timeoutMs, retries: 0, signal: this.signal })
    try {
      return await call.run(MavCmd.DO_SET_MISSION_CURRENT, [seq, Number(reset)])
    } catch (error) {
      if (isTimeout(error)) {
        const what = 'it is not known what the vehicle flies to'
        throw new MissionError('TIMEOUT', `no answer to setting item ${seq} as the current one: ${what}`)
      }
      throw error
    }
  }

  /**
   * MISSION_SET_CURRENT (the message the vehicle announces as deprecated), SENT ONCE (see `setCurrent`): done when the
   * vehicle says that item is the current one (MISSION_CURRENT) within the timeout; otherwise a `TIMEOUT` (it is not known
   * what the vehicle flies to).
   *
   * @param seq the item
   */
  async setCurrentMessage(seq: number): Promise<void> {
    checkSeq(seq)
    checkAborted(this.signal, 'setting the current item')
    const reply = this.conn.waitFor(r => isCurrent(r, this.target, seq), this.timeoutMs, this.signal)
    const m = new MissionSetCurrent()
    m.targetSystem = this.target.system
    m.targetComponent = this.target.component
    m.seq = seq
    await this.conn.send(m)

    if ((await reply) !== null) {
      return
    }
    checkAborted(this.signal, 'setting the current item')
    const what = 'it is not known what it flies to'
    throw new MissionError('TIMEOUT', `the vehicle did not say that item ${seq} is the current one: ${what}`)
  }

  /**
   * Runs one transfer of `type`: the type is reserved (BUSY when it is already) and listened to while `work` runs.
   *
   * @param type the MAV_MISSION_TYPE
   * @param work the transfer
   * @returns what the transfer gives
   */
  private async transfer<T>(type: number, work: (inbox: Inbox) => Promise<T>): Promise<T> {
    if (this.working.get(type) ?? false) {
      throw new MissionError('BUSY', `a ${MavMissionType.nameOf(type) ?? 'mission'} transfer is already going on`)
    }
    this.working.set(type, true)
    const inbox = new Inbox(this.conn, this.target, type)
    try {
      return await work(inbox)
    } finally {
      inbox.close()
      this.working.set(type, false)
    }
  }

  /**
   * The upload: the count, then each item the vehicle asks for, until its ack.
   *
   * @param inbox what the vehicle says
   * @param items the items
   * @param type the MAV_MISSION_TYPE
   */
  private async sendItems(inbox: Inbox, items: MissionEntry[], type: number): Promise<void> {
    const u: Upload = { items, type, lastSent: -1, done: 0, reachedEnd: items.length === 0, silent: 0 }
    const deadline = Date.now() + this.overallMs
    await this.conn.send(this.countOf(items.length, type))

    for (;;) {
      checkAborted(this.signal, 'the upload')
      checkDeadline(deadline, 'the upload')
      // eslint-disable-next-line no-await-in-loop -- one message after the other
      const r = await inbox.next(this.timeoutMs, this.signal)
      // eslint-disable-next-line no-await-in-loop -- one message after the other
      if (await this.uploadStep(u, r)) {
        return
      }
    }
  }

  /**
   * Takes what the vehicle said during an upload (or that it said nothing).
   *
   * @param u the upload
   * @param r the message, or null after a wait with none
   * @returns true when the upload is done
   */
  private async uploadStep(u: Upload, r: Received | null): Promise<boolean> {
    if (r === null) {
      await this.uploadSilence(u)

      return false
    }
    u.silent = 0
    const asked = requestedSeq(r.message)
    if (asked >= 0) {
      await this.sendItem(u, asked)

      return false
    }

    return r.message instanceof MissionAck && uploadAcked(u, r.message)
  }

  /**
   * A wait in which the vehicle said nothing: a `TIMEOUT` after the retries. Only the count is sent again, and only before
   * the vehicle asked for anything (then it knows nothing of the transfer). Once it has asked, nothing is sent that it did
   * not ask for: it asks again by itself when an item is lost (ArduPilot: about every second), and an item it did not ask
   * for could be taken for a mistake and end the transfer.
   *
   * @param u the upload
   */
  private async uploadSilence(u: Upload): Promise<void> {
    checkAborted(this.signal, 'the upload')
    u.silent += 1

    if (u.silent > this.retries) {
      const what = 'it is not known what it has'
      throw new MissionError('TIMEOUT', `the vehicle went quiet after ${u.lastSent + 1} of ${u.items.length} items: ${what}`)
    }
    if (u.lastSent < 0) {
      await this.conn.send(this.countOf(u.items.length, u.type))
    }
  }

  /**
   * Answers the vehicle's request for item `seq`, and tells the progress.
   *
   * @param u the upload
   * @param seq the item asked for
   */
  private async sendItem(u: Upload, seq: number): Promise<void> {
    const n = u.items.length
    if (seq >= n) {
      throw new MissionError('PROTOCOL', `the vehicle asked for item ${seq} of ${n}`)
    }
    u.lastSent = seq
    await this.conn.send(this.itemOf(u.items[seq]!, seq, u.type))

    if (seq + 1 > u.done) {
      u.done = seq + 1
      this.progress(u.done, n)
    }
    u.reachedEnd ||= seq === n - 1
  }

  /**
   * The download: the count, each item, and the ack.
   *
   * @param inbox what the vehicle says
   * @param type the MAV_MISSION_TYPE
   * @returns the items
   */
  private async receiveItems(inbox: Inbox, type: number): Promise<MissionEntry[]> {
    const deadline = Date.now() + this.overallMs
    const count = await this.askCount(inbox, type, deadline)
    const items: MissionEntry[] = []
    for (let seq = 0; seq < count; seq++) {
      // eslint-disable-next-line no-await-in-loop -- one item after the other
      items.push(await this.askItem(inbox, type, seq, deadline))
      this.progress(seq + 1, count)
    }
    await this.conn.send(this.ackOf(MavMissionResult.ACCEPTED, type))

    return items
  }

  /**
   * The count: MISSION_REQUEST_LIST, asked again when it is not answered.
   *
   * @param inbox what the vehicle says
   * @param type the MAV_MISSION_TYPE
   * @param deadline when the transfer must be done
   * @returns the count
   */
  private askCount(inbox: Inbox, type: number, deadline: number): Promise<number> {
    return this.askUntil(inbox, {
      deadline,
      request: () => this.listOf(type),
      quiet: () => new MissionError('TIMEOUT', `the vehicle did not say how many items the ${typeName(type)} has`),
      take: m => this.countIn(m, type),
    })
  }

  /**
   * The count a MISSION_COUNT says.
   *
   * @param m the message
   * @param type the MAV_MISSION_TYPE
   * @returns the count, or null for another message
   */
  private countIn(m: MavLinkData | null, type: number): number | null {
    if (m instanceof MissionCount) {
      if (m.count > this.maxItems) {
        const most = `at most ${this.maxItems} are taken`
        throw new MissionError('TOO_MANY', `the vehicle says the ${typeName(type)} has ${m.count} items (${most})`)
      }

      return m.count
    }
    checkRefusal(m, `the vehicle refused the ${typeName(type)}`)

    return null
  }

  /**
   * Item `seq`: MISSION_REQUEST_INT, asked again when it does not come. Items that are not it (a late one) are let go.
   *
   * @param inbox what the vehicle says
   * @param type the MAV_MISSION_TYPE
   * @param seq the item
   * @param deadline when the transfer must be done
   * @returns the item
   */
  private askItem(inbox: Inbox, type: number, seq: number, deadline: number): Promise<MissionEntry> {
    return this.askUntil(inbox, {
      deadline,
      request: () => this.requestOf(seq, type),
      quiet: () => new MissionError('TIMEOUT', `the vehicle did not send item ${seq}`),
      take: m => {
        if (m instanceof MissionItemInt && m.seq === seq) {
          return itemFrom(m)
        }
        checkRefusal(m, 'the vehicle stopped the download')

        return null
      },
    })
  }

  /**
   * Sends a request and waits for its answer, sending it again after each wait with none, `retries` times.
   *
   * @param inbox what the vehicle says
   * @param ask the request and what answers it
   * @returns the answer
   */
  private async askUntil<T>(inbox: Inbox, ask: Asking<T>): Promise<T> {
    const state = { silent: 0 }
    await this.conn.send(ask.request())

    for (;;) {
      checkAborted(this.signal, 'the download')
      checkDeadline(ask.deadline, 'the download')
      // eslint-disable-next-line no-await-in-loop -- one message after the other
      const r = await inbox.next(this.timeoutMs, this.signal)
      // eslint-disable-next-line no-await-in-loop -- one message after the other
      const v = r === null ? await this.askAgain(ask, state) : ask.take(r.message)
      if (v !== null) {
        return v
      }
    }
  }

  /**
   * A wait with no answer: the request again, or the `quiet` error after the retries.
   *
   * @param ask the request
   * @param state how many waits in a row had no answer
   * @param state.silent the count
   * @returns null (no answer yet)
   */
  private async askAgain<T>(ask: Asking<T>, state: { silent: number }): Promise<null> {
    checkAborted(this.signal, 'the download')
    state.silent += 1

    if (state.silent > this.retries) {
      throw ask.quiet()
    }
    await this.conn.send(ask.request())

    return null
  }

  /**
   * MISSION_CLEAR_ALL, sent once, and the wait for its ack.
   *
   * @param inbox what the vehicle says
   * @param type the MAV_MISSION_TYPE
   */
  private async clearOnce(inbox: Inbox, type: number): Promise<void> {
    checkAborted(this.signal, 'the clear')
    const m = new MissionClearAll()
    m.targetSystem = this.target.system
    m.targetComponent = this.target.component
    m.missionType = type
    await this.conn.send(m)
    const until = Date.now() + this.timeoutMs
    for (;;) {
      checkAborted(this.signal, 'the clear')
      // eslint-disable-next-line no-await-in-loop -- one message after the other
      const r = await inbox.next(Math.max(until - Date.now(), 0), this.signal)
      if (r === null) {
        checkAborted(this.signal, 'the clear')
        const what = 'it is not known whether the vehicle cleared it, read it to see'
        throw new MissionError('TIMEOUT', `no answer to clearing the ${typeName(type)}: ${what}`)
      }
      if (r.message instanceof MissionAck) {
        checkRefusal(r.message, `the vehicle did not clear the ${typeName(type)}`)

        return
      }
    }
  }

  /**
   * A MISSION_COUNT.
   *
   * @param n the count
   * @param type the MAV_MISSION_TYPE
   * @returns the message
   */
  private countOf(n: number, type: number): MissionCount {
    const m = new MissionCount()
    m.targetSystem = this.target.system
    m.targetComponent = this.target.component
    m.count = n
    m.missionType = type

    return m
  }

  /**
   * A MISSION_REQUEST_LIST.
   *
   * @param type the MAV_MISSION_TYPE
   * @returns the message
   */
  private listOf(type: number): MissionRequestList {
    const m = new MissionRequestList()
    m.targetSystem = this.target.system
    m.targetComponent = this.target.component
    m.missionType = type

    return m
  }

  /**
   * A MISSION_REQUEST_INT.
   *
   * @param seq the item
   * @param type the MAV_MISSION_TYPE
   * @returns the message
   */
  private requestOf(seq: number, type: number): MissionRequestInt {
    const m = new MissionRequestInt()
    m.targetSystem = this.target.system
    m.targetComponent = this.target.component
    m.seq = seq
    m.missionType = type

    return m
  }

  /**
   * A MISSION_ACK.
   *
   * @param result the MAV_MISSION_RESULT
   * @param type the MAV_MISSION_TYPE
   * @returns the message
   */
  private ackOf(result: number, type: number): MissionAck {
    const m = new MissionAck()
    m.targetSystem = this.target.system
    m.targetComponent = this.target.component
    m.type = result
    m.missionType = type

    return m
  }

  /**
   * The MISSION_ITEM_INT of an item.
   *
   * @param item the item
   * @param seq its seq
   * @param type the MAV_MISSION_TYPE
   * @returns the message
   */
  private itemOf(item: MissionEntry, seq: number, type: number): MissionItemInt {
    const m = new MissionItemInt()
    m.targetSystem = this.target.system
    m.targetComponent = this.target.component
    m.seq = seq
    m.frame = item.frame
    m.command = item.command
    m.current = item.current
    m.autocontinue = item.autocontinue
    m.param1 = item.param1
    m.param2 = item.param2
    m.param3 = item.param3
    m.param4 = item.param4
    m.x = item.x
    m.y = item.y
    m.z = item.z
    m.missionType = type

    return m
  }
}

/**
 * What the vehicle says of the mission it is flying: the item it is on (MISSION_CURRENT) and the last it reached
 * (MISSION_ITEM_REACHED). The vehicle sends them at the rate the telemetry rates give them (ArduPilot: MISSION_CURRENT
 * about once a second; ask for more with `CommandCall.setMessageInterval`). `conn.run()` must be running.
 */
export class MissionProgress {
  private readonly listener: number
  /** The item the vehicle is on, -1 before it said. */
  current = -1
  /** How many items it says it has (0: not said; 65535: no mission). */
  total = 0
  /** MISSION_STATE (see `MissionState`); 0 when it does not say. */
  state = 0
  /** The last item it said it reached, -1 before it said. */
  reached = -1
  /**
   * Called with (current, total, state) every time MISSION_CURRENT arrives.
   *
   * @returns nothing (what it returns is ignored)
   */
  onCurrent: (current: number, total: number, state: number) => void = () => undefined
  /**
   * Called with the seq of every MISSION_ITEM_REACHED.
   *
   * @returns nothing (what it returns is ignored)
   */
  onReached: (seq: number) => void = () => undefined

  /**
   * Starts listening.
   *
   * @param conn the connection
   * @param target the vehicle
   */
  constructor(private readonly conn: MavLinkConnection, private readonly target: Target) {
    this.listener = conn.on(r => this.seen(r))
  }

  /**
   * Takes note of MISSION_CURRENT and MISSION_ITEM_REACHED from the vehicle.
   *
   * @param r a message
   */
  private seen(r: Received): void {
    const m = r.message
    if (!from(r, this.target)) {
      return
    }
    if (m instanceof MissionCurrent) {
      this.current = m.seq
      this.total = m.total
      this.state = m.missionState
      this.onCurrent(this.current, this.total, this.state)
    } else if (m instanceof MissionItemReached) {
      this.reached = m.seq
      this.onReached(this.reached)
    }
  }

  /** Stops listening. */
  stop(): void {
    this.conn.off(this.listener)
  }
}
