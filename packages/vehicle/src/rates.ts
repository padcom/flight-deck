// Telemetry rates: the rate of each message a vehicle sends, asked for in one place and held.
//
// MAV_CMD_SET_MESSAGE_INTERVAL sets the interval of one message (https://mavlink.io/en/services/command.html). Where the
// vehicle does not honour it, REQUEST_DATA_STREAM asks for the stream the message belongs to instead. A stream is a
// group of messages with one rate, so the rate asked for a stream is the highest of the messages held in it, and the
// others in the group come at that rate too.
//
// A vehicle that reboots forgets what it was asked. The manager notices a reboot (the vehicle's time_boot_ms goes back)
// or a reconnect (it was silent, then speaks again), and asks again for everything it holds. It works on any
// `MavLinkConnection`, so over a `MavLinkRouter` too, one manager per vehicle.
//
// Requests go one at a time. A COMMAND_ACK says which command it answers but not which request, so two
// SET_MESSAGE_INTERVAL commands in flight at once would take each other's acknowledgement.
import {
  CommandLong, MavCmd, MavLinkError, MavResult, RequestDataStream, SystemTime, delay, readU32,
  type MavLinkConnection, type Received,
} from '@flight-deck/mavlink'
import { CommandCall, type Target, from } from './operations'

/** How a `TelemetryRates` waits, retries and watches. */
export interface RatesOptions {
  /** How long a vehicle may say nothing before its next message counts as a reconnect (default 5000 ms). */
  silenceMs?: number
  /** How long to wait after noticing a reboot before asking again, for the vehicle to be ready (default 500 ms). */
  settleMs?: number
  /** How long to wait for the acknowledgement of one request (default 500 ms). */
  timeoutMs?: number
  /** How many times to ask again when no acknowledgement comes (default 2). */
  retries?: number
  /** How far behind its own clock a vehicle's time_boot_ms may be before that is taken as a reboot (default 250 ms). */
  toleranceMs?: number
  /**
   * How often, while the manager holds a rate, to ask the vehicle for SYSTEM_TIME (default 2000 ms; 0 never). A vehicle
   * that restarts without its link going down goes on sending heartbeats, which say nothing of how long it has been up,
   * and the messages that do (ATTITUDE, say) are the ones it forgot to send; SYSTEM_TIME asked for once is not
   * forgotten, and its time_boot_ms gives the restart away.
   */
  watchMs?: number
}

/** How one rate was asked for. */
export interface RateResult {
  /** The message. */
  messageId: number
  /**
   * `interval` (SET_MESSAGE_INTERVAL was acknowledged as accepted), `stream` (REQUEST_DATA_STREAM, which is not
   * acknowledged: it is sent, not confirmed) or `none` (neither works for this message, or the request itself failed,
   * as when asking again after a reboot and the connection is broken).
   */
  method: string
  /** Whether the request was accepted or sent. */
  ok: boolean
  /** The MAV_RESULT of SET_MESSAGE_INTERVAL, or -1 when no acknowledgement came. */
  result: number
}

/** A rate that is held. */
export interface HeldRate {
  /** The message. */
  messageId: number
  /** Microseconds between messages; -1 for off. */
  intervalUs: number
  /** How it was last asked for, as in `RateResult`. */
  method: string
}

/**
 * The stream each message is in, as ArduPilot documents its SRn_ parameters (message id, MAV_DATA_STREAM). Other
 * messages have no stream to fall back to.
 */
const STREAM_OF = new Map<number, number>([
  [1, 2], // SYS_STATUS: EXTENDED_STATUS
  [24, 2], // GPS_RAW_INT
  [42, 2], // MISSION_CURRENT
  [62, 2], // NAV_CONTROLLER_OUTPUT
  [125, 2], // POWER_STATUS
  [27, 1], // RAW_IMU: RAW_SENSORS
  [29, 1], // SCALED_PRESSURE
  [116, 1], // SCALED_IMU2
  [36, 3], // SERVO_OUTPUT_RAW: RC_CHANNELS
  [65, 3], // RC_CHANNELS
  [32, 6], // LOCAL_POSITION_NED: POSITION
  [33, 6], // GLOBAL_POSITION_INT
  [30, 10], // ATTITUDE: EXTRA1
  [74, 11], // VFR_HUD: EXTRA2
  [2, 12], // SYSTEM_TIME: EXTRA3
  [241, 12], // VIBRATION
  [191, 12], // MAG_CAL_PROGRESS
  [192, 12], // MAG_CAL_REPORT
])

/**
 * The stream a message is in.
 *
 * @param messageId the message
 * @returns the MAV_DATA_STREAM, or -1
 */
function streamOf(messageId: number): number {
  return STREAM_OF.get(messageId) ?? -1
}

/**
 * How many times in a row the rates are asked for again after a reboot, when the connection fails or the vehicle reboots
 * again meanwhile.
 */
const MAX_PASSES = 3

/**
 * The interval in microseconds for `hz` (0.001 to 1000); an `INVALID_RATE` MavLinkError for another.
 *
 * @param hz messages a second
 * @returns the interval
 */
function intervalOf(hz: number): number {
  if (!(hz >= 0.001 && hz <= 1000)) {
    throw new MavLinkError('INVALID_RATE', `a rate is 0.001 to 1000 Hz, not ${hz}`)
  }

  return Math.max(Math.round(1_000_000 / hz), 1)
}

/**
 * The interval asked for while leases are out: the fastest lease's, or the base when that is faster (a lease only raises
 * a rate: a base that is faster than every lease stays, and a base that is off limits nothing).
 *
 * @param own the base, if any
 * @param fastest the fastest lease's interval
 * @returns the interval
 */
function faster(own: number | undefined, fastest: number): number {
  return own !== undefined && own > 0 && own < fastest ? own : fastest
}

/**
 * A result of nothing done.
 *
 * @param messageId the message
 * @param result the MAV_RESULT, or -1
 * @returns the result
 */
function none(messageId: number, result = -1): RateResult {
  return { messageId, method: 'none', ok: false, result }
}

/** A rate borrowed from a `TelemetryRates` (see `borrow`). */
export class RateLease {
  /** How the borrowed rate was asked for. */
  result: RateResult
  /** Whether it was given back. */
  released = false

  /**
   * A lease.
   *
   * @param rates the manager
   * @param messageId the message
   * @param intervalUs the rate it asks for, in microseconds between messages
   */
  constructor(private readonly rates: TelemetryRates, readonly messageId: number, readonly intervalUs: number) {
    this.result = none(messageId)
  }

  /**
   * Gives the rate back: what is asked for is then what the other leases that are out need, else the base (what `set`
   * and `off` gave the message, also while this was out), else the vehicle's own rate. Does it once: a second call does
   * nothing, and says false. Never throws: false too when the vehicle did not take it, or the manager was stopped (what
   * the vehicle sends is then up to it, and to its own timeouts).
   *
   * @returns whether the vehicle took it
   */
  async release(): Promise<boolean> {
    if (this.released) {
      return false
    }
    this.released = true

    try {
      const r = await this.rates.unlease(this)

      return r.ok
    } catch {
      return false
    }
  }
}

/** The rate of each message a vehicle sends, asked for in one place and held. */
export class TelemetryRates {
  private readonly options: Required<RatesOptions>
  /**
   * message id -> interval in microseconds (-1: off), in the order they were asked for: what is asked of the vehicle now
   * (the fastest borrowed rate while one is out, else the base).
   */
  private readonly wanted = new Map<number, number>()
  /**
   * message id -> the rate that `set`, `off`, `restore` and `reset` last gave it (microseconds, -1 off): what a message is
   * at when no lease of it is out. A change made while leases are out is kept here, and is what is given back after
   * them.
   */
  private readonly base = new Map<number, number>()
  /** message id -> the leases of it that are out. */
  private readonly leases = new Map<number, RateLease[]>()
  private readonly methods = new Map<number, string>()
  /** message id -> where time_boot_ms is in its payload, or -1 if it has none. */
  private readonly bootField = new Map<number, number>()
  private readonly handlers: ((results: RateResult[]) => void)[] = []
  private readonly listener: number
  private lastSeen = 0
  /**
   * The time_boot_ms of the last message that had one, per component (each has its own clock when the target is the
   * whole system), and when (ms since 1970) that arrived.
   */
  private lastBoot = new Map<number, number>()
  private lastBootAt = new Map<number, number>()
  /** One request at a time: whoever holds the turn is on the vehicle, the others wait. */
  private busy = false
  private readonly waiters: (() => void)[] = []
  /** Asking again after a reboot: waiting for the vehicle to settle, or going through the rates. */
  private scheduled = false
  private running = false
  private timer?: ReturnType<typeof setTimeout>
  /** The timer that asks for SYSTEM_TIME while something is held. */
  private watcher: ReturnType<typeof setInterval> | null = null
  /** A reboot or silence was noticed while the rates were being asked again: go through them once more after. */
  private again = false
  /** A request failed with an error (not a refusal) in the pass that is running. */
  private hadError = false
  private reboots = 0
  private stopped = false

  /**
   * A manager; it starts watching the connection.
   *
   * @param conn the connection
   * @param target the vehicle
   * @param options how to wait, retry and watch
   */
  constructor(private readonly conn: MavLinkConnection, private readonly target: Target, options: RatesOptions = {}) {
    this.options = { silenceMs: 5000, settleMs: 500, timeoutMs: 500, retries: 2, toleranceMs: 250, watchMs: 2000, ...options }
    this.listener = conn.on(r => this.seen(r))
  }

  /**
   * Asks for `messageId` at `hz` messages a second (0.001 to 1000), and holds the rate.
   *
   * @param messageId the message
   * @param hz the rate
   * @returns how it was asked for
   */
  async set(messageId: number, hz: number): Promise<RateResult> {
    this.base.set(messageId, intervalOf(hz))
    const result = await this.hold(messageId)

    return result
  }

  /**
   * Switches `messageId` off, and holds that.
   *
   * @param messageId the message
   * @returns how it was asked for
   */
  off(messageId: number): Promise<RateResult> {
    this.base.set(messageId, -1)

    return this.hold(messageId)
  }

  /**
   * Gives `messageId` back to the vehicle's own rate, and stops holding anything for it. Only SET_MESSAGE_INTERVAL can do
   * that; a vehicle that has only streams keeps the rate it was last given. While a lease of it is out the vehicle stays
   * at the leased rate, and gets its own rate when the last lease is released.
   *
   * @param messageId the message
   * @returns how it was asked for
   */
  reset(messageId: number): Promise<RateResult> {
    this.base.delete(messageId)

    return this.hold(messageId)
  }

  /**
   * Borrows a rate for a while: asks for `messageId` at `hz` as `set` does, until `release` of the lease. For a screen
   * that wants a message faster only while it is shown. The rate asked for is the base (what `set`, `off` and `reset`
   * gave it) while no lease is out; while some are, the shortest interval of the leases and the base (a lease raises a
   * rate, it never slows one): they may be released in any order, and a change of the base while they are out is not
   * lost. The last lease to go gives the base back (or the vehicle's own rate, when there is none).
   *
   * @param messageId the message
   * @param hz the rate
   * @returns the lease
   */
  async borrow(messageId: number, hz: number): Promise<RateLease> {
    const lease = new RateLease(this, messageId, intervalOf(hz))
    this.leases.set(messageId, [...this.leases.get(messageId) ?? [], lease])

    try {
      lease.result = await this.hold(messageId)
    } catch (error) {
      this.drop(lease)
      throw error
    }

    return lease
  }

  /**
   * Puts a rate back to `intervalUs` (microseconds between messages, -1 for off), or, with null, gives the message back to
   * the vehicle's own rate and stops holding anything for it (`reset`): as a change of the base.
   *
   * @param messageId the message
   * @param intervalUs the interval, or null
   * @returns how it was asked for
   */
  restore(messageId: number, intervalUs: number | null): Promise<RateResult> {
    if (intervalUs === null) {
      return this.reset(messageId)
    }
    this.base.set(messageId, intervalUs)

    return this.hold(messageId)
  }

  /**
   * Takes a lease out of the leases that are out, and asks for what is wanted without it. Used by `RateLease.release`.
   *
   * @param lease the lease
   * @returns how it was asked for
   */
  unlease(lease: RateLease): Promise<RateResult> {
    this.drop(lease)

    return this.hold(lease.messageId)
  }

  /**
   * The fastest interval of the leases of `messageId` that are out.
   *
   * @param messageId the message
   * @returns the interval, or null when none is out
   */
  private leased(messageId: number): number | null {
    const out = this.leases.get(messageId)

    return out?.length ? Math.min(...out.map(l => l.intervalUs)) : null
  }

  /**
   * What `messageId` is to be at: the base while no lease is out; while some are, the shortest interval of the leases and
   * the base (a lease only raises a rate: a base that is faster than every lease stays, and a base that is off limits
   * nothing); with neither, nothing.
   *
   * @param messageId the message
   * @returns the interval, or null
   */
  private effective(messageId: number): number | null {
    const fastest = this.leased(messageId)
    const own = this.base.get(messageId)
    if (fastest === null) {
      return own ?? null
    }

    return faster(own, fastest)
  }

  /**
   * Holds nothing for `messageId` any more, and asks nothing again for it after a reboot.
   *
   * @param messageId the message
   */
  private forget(messageId: number): void {
    this.wanted.delete(messageId)
    this.methods.delete(messageId)

    if (this.wanted.size === 0) {
      this.stopWatching()
    }
  }

  /**
   * Removes a lease from those that are out, and what is wanted follows (the request is `hold`'s): when nothing is wanted
   * any more nothing is held.
   *
   * @param lease the lease
   */
  private drop(lease: RateLease): void {
    const id = lease.messageId
    const rest = (this.leases.get(id) ?? []).filter(one => one !== lease)
    if (rest.length === 0) {
      this.leases.delete(id)
    } else {
      this.leases.set(id, rest)
    }
    const now = this.effective(id)
    if (now === null) {
      // Nothing is wanted for it any more: nothing is held, and nothing is asked again after a reboot.
      this.forget(id)
    } else {
      this.wanted.set(id, now)
    }
  }

  /**
   * Asks the vehicle for what `messageId` is to be at (see `effective`), and holds it; with nothing to hold it gives the
   * message back to the vehicle's own rate.
   *
   * @param messageId the message
   * @returns how it was asked for
   */
  private async hold(messageId: number): Promise<RateResult> {
    const interval = this.effective(messageId)
    if (interval === null) {
      this.forget(messageId)
      const given = await this.request(messageId, 0)
      this.methods.delete(messageId)

      return given
    }
    this.wanted.set(messageId, interval)
    this.startWatching()

    return this.request(messageId, null)
  }

  /**
   * What is held, in the order it was asked for.
   *
   * @returns the rates
   */
  held(): HeldRate[] {
    return [...this.wanted].map(([messageId, intervalUs]) => ({
      messageId, intervalUs, method: this.methods.get(messageId) ?? 'none',
    }))
  }

  /**
   * Whether the manager is asking the vehicle for SYSTEM_TIME to see a restart (it does while something is held).
   *
   * @returns true while it is
   */
  watching(): boolean {
    return this.watcher !== null
  }

  /**
   * How many reboots or reconnects were noticed.
   *
   * @returns the count
   */
  rebootCount(): number {
    return this.reboots
  }

  /**
   * Calls `handler` with the results each time the rates were asked for again after a reboot or reconnect.
   *
   * @param handler the handler
   */
  onReapplied(handler: (results: RateResult[]) => void): void {
    this.handlers.push(handler)
  }

  /**
   * One rate asked for again; a failure is its result.
   *
   * @param id the message
   * @returns how it was asked for
   */
  private async requestOrFailure(id: number): Promise<RateResult> {
    try {
      return await this.request(id, null)
    } catch {
      this.hadError = true

      return none(id)
    }
  }

  /**
   * Asks for everything held again, one after the other (after a reconnect that the manager could not see, say, such as
   * a new connection). A rate that fails is in its result, and the others are still asked for. Nothing is asked once the
   * manager has been stopped.
   *
   * @returns how each was asked for
   */
  async reapply(): Promise<RateResult[]> {
    const results: RateResult[] = []
    for (const id of [...this.wanted.keys()]) {
      if (this.stopped) {
        break
      }
      if (this.wanted.has(id)) {
        // eslint-disable-next-line no-await-in-loop -- one request after the other
        results.push(await this.requestOrFailure(id))
      }
    }

    return results
  }

  /**
   * Stops watching the connection, and cancels asking again after a reboot, scheduled or begun (the request that is on
   * the vehicle at that moment finishes). What was asked for stays asked for, on the vehicle.
   */
  stop(): void {
    this.stopped = true
    this.conn.off(this.listener)
    this.stopWatching()

    if (this.scheduled) {
      clearTimeout(this.timer)
      this.scheduled = false
    }
  }

  /** While something is held, asks for SYSTEM_TIME every `watchMs`, so a restart that leaves the link up is seen. */
  private startWatching(): void {
    if (this.options.watchMs > 0 && this.watcher === null && !this.stopped) {
      this.watcher = setInterval(() => {
        void this.poll()
      }, this.options.watchMs)
    }
  }

  /** Stops asking for SYSTEM_TIME. */
  private stopWatching(): void {
    if (this.watcher !== null) {
      clearInterval(this.watcher)
      this.watcher = null
    }
  }

  /**
   * MAV_CMD_REQUEST_MESSAGE for SYSTEM_TIME, sent without waiting for the answer: the SYSTEM_TIME that comes back goes
   * through `seen` like any message, and its time_boot_ms is compared with the vehicle's clock.
   */
  private async poll(): Promise<void> {
    if (this.stopped || this.wanted.size === 0) {
      return
    }
    const c = new CommandLong()
    c.targetSystem = this.target.system
    c.targetComponent = this.target.component
    c.command = MavCmd.REQUEST_MESSAGE
    c.param1 = SystemTime.MSG_ID

    try {
      await this.conn.send(c)
    } catch {
      // The link is down; the silence will be noticed when it comes back.
    }
  }

  /** Takes the turn to talk to the vehicle, waiting behind whoever has it. */
  private async acquire(): Promise<void> {
    if (!this.busy) {
      this.busy = true

      return
    }
    await new Promise<void>(resolve => {
      this.waiters.push(resolve)
    })
  }

  /** Hands the turn to the one that has waited longest, or frees it. */
  private release(): void {
    const next = this.waiters.shift()
    if (next === undefined) {
      this.busy = false
    } else {
      next()
    }
  }

  /**
   * One request, after those before it.
   *
   * @param messageId the message
   * @param explicit the interval to ask for (0 to give the message back); null asks for what is held for it now, which is
   * the latest, however long the request waited for its turn
   * @returns how it was asked for
   */
  private async request(messageId: number, explicit: number | null): Promise<RateResult> {
    await this.acquire()

    try {
      return await this.requestNow(messageId, explicit)
    } finally {
      this.release()
    }
  }

  /**
   * The interval a request asks for.
   *
   * @param messageId the message
   * @param explicit the interval given, or null for what is held
   * @returns the interval, or null when nothing is held for it any more (it was reset while the request waited)
   */
  private intervalFor(messageId: number, explicit: number | null): number | null {
    return explicit ?? this.wanted.get(messageId) ?? null
  }

  /**
   * SET_MESSAGE_INTERVAL; or, if the vehicle does not accept it (or does not answer), REQUEST_DATA_STREAM.
   *
   * @param messageId the message
   * @param explicit the interval to ask for, or null for what is held
   * @returns how it was asked for
   */
  private async requestNow(messageId: number, explicit: number | null): Promise<RateResult> {
    const intervalUs = this.intervalFor(messageId, explicit)
    if (intervalUs === null) {
      return none(messageId)
    }
    const result = await this.setInterval(messageId, intervalUs)
    if (result === MavResult.ACCEPTED) {
      this.remember(messageId, 'interval')

      return { messageId, method: 'interval', ok: true, result }
    }

    return this.fallBack(messageId, intervalUs, result)
  }

  /**
   * SET_MESSAGE_INTERVAL.
   *
   * @param messageId the message
   * @param intervalUs the interval
   * @returns the MAV_RESULT, or -1 when no acknowledgement came
   */
  private async setInterval(messageId: number, intervalUs: number): Promise<number> {
    try {
      const { timeoutMs, retries } = this.options
      const calls = new CommandCall(this.conn, this.target, { timeoutMs, retries })

      return await calls.setMessageInterval(messageId, intervalUs)
    } catch (error) {
      // No acknowledgement. An unsupported command is often just not answered, so try the streams.
      if (error instanceof MavLinkError) {
        return -1
      }
      throw error
    }
  }

  /**
   * REQUEST_DATA_STREAM for the message's stream, when it has one and is not being given back.
   *
   * @param messageId the message
   * @param intervalUs the interval
   * @param result the MAV_RESULT of SET_MESSAGE_INTERVAL
   * @returns how it was asked for
   */
  private async fallBack(messageId: number, intervalUs: number, result: number): Promise<RateResult> {
    const stream = streamOf(messageId)
    if (stream < 0 || intervalUs === 0) {
      this.remember(messageId, 'none')

      return none(messageId, result)
    }
    await this.requestStream(stream)
    this.remember(messageId, 'stream')

    return { messageId, method: 'stream', ok: true, result }
  }

  /**
   * How `messageId` was last asked for, kept only while a rate is held for it.
   *
   * @param messageId the message
   * @param method how
   */
  private remember(messageId: number, method: string): void {
    if (this.wanted.has(messageId)) {
      this.methods.set(messageId, method)
    }
  }

  /**
   * REQUEST_DATA_STREAM for `stream`, at the highest rate any message held in it needs (off if they are all off).
   *
   * @param stream the MAV_DATA_STREAM
   */
  private async requestStream(stream: number): Promise<void> {
    const rates = [...this.wanted]
      .filter(([id, interval]) => streamOf(id) === stream && interval > 0)
      .map(([, interval]) => Math.ceil(1_000_000 / interval))
    const hz = Math.max(0, ...rates)
    const m = new RequestDataStream()
    m.targetSystem = this.target.system
    m.targetComponent = this.target.component
    m.reqStreamId = stream
    m.reqMessageRate = Math.min(hz, 65535)
    m.startStop = hz > 0 ? 1 : 0
    await this.conn.send(m)
  }

  /**
   * Where time_boot_ms is in a message's payload, found in the registry and remembered.
   *
   * @param msgid the message id
   * @returns the offset, or -1 if it has none
   */
  private findBootField(msgid: number): number {
    const field = this.conn.registry.get(msgid)?.fields.findLast(f => f.source === 'time_boot_ms')
    const found = field?.offset ?? -1
    this.bootField.set(msgid, found)

    return found
  }

  /**
   * The vehicle's time since boot in a message that has it.
   *
   * @param r the message
   * @returns the time (ms), or -1
   */
  private bootTimeOf(r: Received): number {
    const { msgid } = r.packet.header
    const at = this.bootField.get(msgid) ?? this.findBootField(msgid)

    return at < 0 ? -1 : readU32(r.packet.payload, at)
  }

  /**
   * Takes note of a message.
   *
   * @param r the message
   */
  private seen(r: Received): void {
    if (!this.stopped && from(r, this.target)) {
      this.check(r)
    }
  }

  /**
   * Asks again when a message from the vehicle shows a reconnect or a reboot.
   *
   * @param r the message
   */
  private check(r: Received): void {
    const now = Date.now()
    const quiet = this.cameBack(now)
    const rebooted = this.clockWentBack(r, now)
    if (quiet || rebooted) {
      this.noticed()
    }
  }

  /**
   * Whether the vehicle spoke after a silence (and notes that it spoke now).
   *
   * @param now the time (ms)
   * @returns true after a silence
   */
  private cameBack(now: number): boolean {
    const quiet = this.lastSeen > 0 && now - this.lastSeen >= this.options.silenceMs
    this.lastSeen = now

    if (quiet) {
      // The clock before a silence says nothing about the one after it: start comparing afresh. Otherwise the vehicle's
      // first message with a boot time, if it comes after one without, would count the same return again.
      this.lastBoot = new Map()
      this.lastBootAt = new Map()
    }

    return quiet
  }

  /**
   * Whether a message's boot time is behind where its component's clock should be by now if it had not rebooted. Each
   * component has a clock of its own, so one is only compared with itself.
   *
   * @param r the message
   * @param now the time (ms)
   * @returns true for a reboot
   */
  private clockWentBack(r: Received, now: number): boolean {
    const boot = this.bootTimeOf(r)
    if (boot < 0) {
      return false
    }
    const component = r.packet.header.compid
    const before = this.lastBoot.get(component)
    const beforeAt = this.lastBootAt.get(component)
    const rebooted = before !== undefined && beforeAt !== undefined
      && boot + this.options.toleranceMs < before + (now - beforeAt)
    this.lastBoot.set(component, boot)
    this.lastBootAt.set(component, now)

    return rebooted
  }

  /** Counts a reboot or reconnect, and asks again for what is held. */
  private noticed(): void {
    this.reboots += 1

    if (this.wanted.size > 0) {
      this.reapplyLater()
    }
  }

  /**
   * Asks again once the vehicle has had `settleMs` to get ready. If that is already waiting, it will cover this too; if
   * the rates are being asked for right now, they are gone through once more when that is done.
   */
  private reapplyLater(): void {
    if (this.stopped || this.scheduled) {
      return
    }
    if (this.running) {
      this.again = true

      return
    }
    this.scheduled = true
    this.timer = setTimeout(() => {
      void this.runReapply()
    }, this.options.settleMs)
  }

  /** Goes through the rates again, a few passes at most. */
  private async runReapply(): Promise<void> {
    this.scheduled = false

    if (this.stopped) {
      return
    }
    this.running = true
    let passes = 0
    let more = true
    while (more) {
      passes += 1
      // eslint-disable-next-line no-await-in-loop -- one pass after the other
      more = await this.pass(passes)
    }
    this.running = false
  }

  /**
   * One pass through the rates, told to the handlers.
   *
   * @param passes which pass this is
   * @returns whether to go through them once more
   */
  private async pass(passes: number): Promise<boolean> {
    this.again = false
    this.hadError = false
    const results = await this.reapplySafely()
    if (this.stopped) {
      return false
    }
    for (const h of this.handlers) {
      h(results)
    }

    if (!this.wantsAnother(passes)) {
      return false
    }

    return this.settled()
  }

  /**
   * `reapply`, a failure noted.
   *
   * @returns the results (none after a failure)
   */
  private async reapplySafely(): Promise<RateResult[]> {
    try {
      return await this.reapply()
    } catch {
      this.hadError = true

      return []
    }
  }

  /**
   * Once more if the vehicle restarted again meanwhile, or a request failed (the connection may be coming back); a few
   * times at most, then the next reboot or reconnect tries again.
   *
   * @param passes how many passes were made
   * @returns true for another
   */
  private wantsAnother(passes: number): boolean {
    return (this.again || this.hadError) && passes < MAX_PASSES
  }

  /**
   * Gives the vehicle `settleMs` before another pass.
   *
   * @returns whether to go on
   */
  private async settled(): Promise<boolean> {
    try {
      await delay(this.options.settleMs)
    } catch {
      return false
    }

    return !this.stopped
  }
}
