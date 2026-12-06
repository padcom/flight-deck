// RC_CHANNELS_OVERRIDE, as a ground station sends it to fly a vehicle with a stick (ArduPilot:
// libraries/GCS_MAVLink/GCS_Common.cpp `handle_rc_channels_override`, libraries/RC_Channel/RC_Channel.cpp
// `set_override`; the simulator, simrc.pi, does the same):
//  - THE DANGER (read before changing anything here): an override IS the radio. While frames come the vehicle obeys
//    them as sticks and switches (a mode switch channel changes the mode; a throttle under the failsafe value is a
//    radio failsafe), the pre-arm "RC not found" check passes, and the vehicle's own radio failsafe is live. What
//    keeps
//    a ground station that dies from holding the sticks is the vehicle's RC_OVERRIDE_TIME (3 s by default; 0 turns
//    overrides off; a NEGATIVE time never expires, and the caller must refuse to send to a vehicle that has one).
//    This
//    helper adds its own, much shorter limit: it sends only while `set` is called often enough (`silenceMs`, 300 ms
//    by
//    default) and, when it is not, sends ONE release frame and stops. It never sends what it was not given lately,
//    and
//    never sends more often than 50 times a second on average (and never two frames closer than half a period),
//    whatever it is asked. `start` forgets everything given before it: the first frame needs a `set` AFTER the
//    start; a
//    release (by the caller, by silence, or by the connection closing) forgets what was set.
//  - a frame carries channels 1 to 16 (the vehicle reads 16; the MAVLink 2 extension channels 17 and 18 are sent as
//    "ignore"). Channels 1 to 8: 65535 leaves the channel to the radio, 0 RELEASES it. Channels 9 to 16: 65535 or 0
//    leave it, 65534 RELEASES it. A pulse is 800 to 2200 µs; anything else is an `INVALID_VALUE` MavLinkError and
//    nothing is sent.
//  - 65535 MEANS "DO NOT TOUCH WHAT IS THERE": the vehicle keeps the last pulse of that channel until its
//    RC_OVERRIDE_TIME lapses. So `NO_OVERRIDE` in `set` for a channel that was a pulse in the frame before is NOT
//    sent
//    as 65535: the channel is RELEASED (0 for 1 to 8, 65534 for 9 to 16) in that frame, and only a channel that was
//    never a pulse (or was released) is sent as 65535.
//  - frames are written one at a time and the write is awaited: a frame counts (`sent`, `released`) only when the
//    write
//    finished. A release that failed is owed and tried again (`RELEASE_TRIES` times, a period apart); `releaseFailed`
//    says it never got out, and a later `release()` tries again. The connection closing (`conn.close()`) or the
//    `signal` aborting starts the release too.
//  - the SENDER's system id must be inside the vehicle's MAV_GCS_SYSID .. MAV_GCS_SYSID_HI (255 by default): from
//    another id the vehicle takes no override, silently. The id is the connection's protocol's, and the caller has to
//    know it.
//  - the release frame sets all 16 channels to release values, once. The vehicle gives the channels back to the radio
//    at once (a vehicle with no receiver reads its channels at their minimum again).
//  - time is a MONOTONIC clock (`clock`, milliseconds since the program began); an elapsed time that is negative
//    counts
//    as expired. Frames are paced against a schedule (start + n * period), not period after period: they do not
//    drift,
//    and a sender that is late sends once and re-syncs, it does not catch up with a burst.
import { MavLinkError, RcChannelsOverride, delay, type MavLinkConnection } from '@flight-deck/mavlink'
import { type Target } from './operations'
import { MAX_PULSE, MIN_PULSE } from './rcchannels'

/** How many channels a frame sets. */
export const OVERRIDE_CHANNELS = 16

/**
 * In `set`: this channel is the radio's, not the override's (sent as "ignore", or as a release when it was a pulse
 * before).
 */
export const NO_OVERRIDE = -1

/** How often frames are sent (Hz) by default. */
export const DEFAULT_RATE_HZ = 25

/** The least rate a rate asked for is held to (Hz). */
export const MIN_RATE_HZ = 10

/** The greatest rate a rate asked for is held to (Hz). */
export const MAX_RATE_HZ = 50

/** How long `set` may not be called (ms) before the sender releases and stops, by default. */
export const DEFAULT_SILENCE_MS = 300

/** The least silence a silence asked for is held to (ms). */
export const MIN_SILENCE_MS = 100

/** The greatest silence a silence asked for is held to (ms). */
export const MAX_SILENCE_MS = 1000

/**
 * How many times a release that failed to be written is tried (a period apart) before it is given up (and
 * `releaseFailed` is set).
 */
export const RELEASE_TRIES = 5

/** What a frame says for "leave it to the radio". */
const IGNORE = 65535

/** What a frame says for "release" on channels 1 to 8. */
const RELEASE_LOW = 0

/** What a frame says for "release" on channels 9 to 16. */
const RELEASE_HIGH = 65534

/** What the sender is told to do. */
export interface RcOptions {
  /** Frames a second (held to `MIN_RATE_HZ` .. `MAX_RATE_HZ`). */
  rateHz?: number
  /** How long without `set` before it releases and stops (held to `MIN_SILENCE_MS` .. `MAX_SILENCE_MS`). */
  silenceMs?: number
  /** When it aborts, the sender releases and stops. */
  signal?: AbortSignal | null
}

/**
 * A value held to a range.
 *
 * @param value the value
 * @param least the least
 * @param most the most
 * @returns the value held
 */
function held(value: number, least: number, most: number): number {
  return Math.min(Math.max(value, least), most)
}

/**
 * The release value of channel `i` (0 based).
 *
 * @param i the channel
 * @returns 0 for channels 1 to 8, 65534 for 9 to 16
 */
function releaseValue(i: number): number {
  return i < 8 ? RELEASE_LOW : RELEASE_HIGH
}

/**
 * What channel `i` says: its pulse, the release when it goes from a pulse to nothing, else "ignore".
 *
 * @param i the channel (0 based)
 * @param now what is set now
 * @param before what the vehicle was last told
 * @returns the value on the wire
 */
function wireOf(i: number, now: number[], before: number[]): number {
  if (now[i] !== NO_OVERRIDE) {
    return now[i]!
  }

  return before[i] === NO_OVERRIDE ? IGNORE : releaseValue(i)
}

/**
 * Checks what `set` is given: at most 16 channels, each `NO_OVERRIDE` or a pulse of 800 to 2200 µs; an
 * `INVALID_VALUE`
 * MavLinkError otherwise.
 *
 * @param pulses the pulses
 */
function checkPulses(pulses: number[]): void {
  if (pulses.length > OVERRIDE_CHANNELS) {
    throw new MavLinkError('INVALID_VALUE', `${pulses.length} channels are more than the ${OVERRIDE_CHANNELS} an override has`)
  }
  const bad = pulses.findIndex(p => p !== NO_OVERRIDE && !(p >= MIN_PULSE && p <= MAX_PULSE))
  if (bad >= 0) {
    throw new MavLinkError('INVALID_VALUE', `channel ${bad + 1} is ${pulses[bad]} µs, not ${MIN_PULSE} to ${MAX_PULSE}`)
  }
}

/** How one release try went: written, failed (try again), or dropped for a newer run. */
type ReleaseTry = 'written' | 'failed' | 'stale'

/** The sender of the override of one vehicle. `conn.run()` need not be running (it only sends). */
export class RcOverride {
  /** The frames a second it sends. */
  readonly rateHz: number
  /** The time between frames (ms). */
  readonly periodMs: number
  /** How long it may go without `set` (ms). */
  readonly silenceMs: number
  /**
   * Milliseconds on a monotonic clock (replaceable, for tests).
   *
   * @returns the time
   */
  clock: () => number = () => Math.trunc(performance.now())
  /** What the next frames carry: a pulse, or `NO_OVERRIDE`, for each of the 16 channels. */
  private readonly values: number[] = Array.from({ length: OVERRIDE_CHANNELS }, () => NO_OVERRIDE)
  /** What the vehicle was last told (written) for each channel: a pulse, or `NO_OVERRIDE`. */
  private readonly told: number[] = Array.from({ length: OVERRIDE_CHANNELS }, () => NO_OVERRIDE)
  /** Whether frames are being sent now. */
  running = false
  /**
   * Why it stopped the last time: `""` while it runs or has not run, `released` (by the caller), `silent` (no `set`
   * in `silenceMs`).
   */
  why = ''
  /** How many frames of pulses were written. */
  sent = 0
  /** How many release frames were written. */
  released = 0
  /**
   * The least time (ms) between two frames of pulses started so far in this run, -1 before there are two (a test
   * reads it).
   */
  closestMs = -1
  private lastFrameAt = -1
  /** How many writes failed. */
  failed = 0
  /**
   * Whether a release was given up (it is still owed: `release()` tries again). THE CALLER MUST READ `releaseFailed`
   * after
   * a release: true means the vehicle may still be holding the last pulses until its RC_OVERRIDE_TIME lapses.
   */
  releaseFailed = false
  /** The signal given in the options. */
  private readonly signal: AbortSignal | null
  /** The function that takes the connection's close hook off (null while there is none). */
  private unhook: (() => void) | null = null
  /** Whether a release is owed: a frame of pulses may have gone out since the last release that was written. */
  private owed = false
  /** Whether `set` was called since `start` (nothing is sent before). */
  private fresh = false
  private releasing = false
  /** Whether a write is out (writes are one at a time). */
  private writing = false
  /** The release under way (what a second `end` waits for). */
  private inFlight: Promise<void> | null = null
  private lastSetAt = 0
  /** Bumped by every start and end: a sending loop of an earlier one stops. */
  private epoch = 0

  /**
   * A sender.
   *
   * @param conn the connection (its protocol's system id must be one the vehicle takes overrides from)
   * @param target the vehicle
   * @param options the rate, the silence and a signal
   */
  constructor(private readonly conn: MavLinkConnection, private readonly target: Target, options: RcOptions = {}) {
    const o = { rateHz: DEFAULT_RATE_HZ, silenceMs: DEFAULT_SILENCE_MS, signal: null, ...options }
    this.rateHz = held(o.rateHz, MIN_RATE_HZ, MAX_RATE_HZ)
    this.periodMs = Math.floor(1000 / this.rateHz)
    this.silenceMs = held(o.silenceMs, MIN_SILENCE_MS, MAX_SILENCE_MS)
    this.signal = o.signal
    // (it does not fire for a signal that is aborted already: `start` looks at `aborted` itself)
    o.signal?.addEventListener('abort', () => {
      void this.end('aborted')
    })
  }

  /**
   * Whether the signal given in the options has aborted: nothing is sent then.
   *
   * @returns true when it has
   */
  isAborted(): boolean {
    return this.signal?.aborted ?? false
  }

  /**
   * What the next frames carry. More than 16, or a pulse outside 800 to 2200 µs, is an `INVALID_VALUE` MavLinkError,
   * and
   * nothing changes. Calling it is what keeps the sender sending: it releases and stops when it is not called for
   * `silenceMs`.
   *
   * @param pulses `pulses[i]` is the pulse (µs) of channel i + 1, or `NO_OVERRIDE`; channels past the end are the
   * radio's
   */
  set(pulses: number[]): void {
    checkPulses(pulses)
    this.values.forEach((_, i) => {
      this.values[i] = pulses[i] ?? NO_OVERRIDE
    })
    this.fresh = true
    this.lastSetAt = this.now()
  }

  /**
   * Starts sending, every `periodMs`, what `set` gives from now on: nothing is sent before the first `set` after the
   * start
   * (what was set before is forgotten), and when none comes within `silenceMs` the sender stops. A second `start`
   * while
   * it runs does nothing.
   */
  start(): void {
    if (this.running || this.refused()) {
      return
    }
    this.forget()
    this.running = true
    this.why = ''
    this.epoch += 1
    // a release that is still being tried for the run before is dropped: it must not land on the pulses of this one
    this.releasing = false
    this.unhook ??= this.conn.onClose(() => this.release())
    this.closestMs = -1
    this.lastFrameAt = -1
    this.lastSetAt = this.now()
    void this.loop(this.epoch)
  }

  /**
   * Whether a start is refused (nothing is sent; a release still owed is sent): the signal aborted, or the
   * connection is
   * being shut down (its close hooks are running, and the stream goes after the grace): a new run would hold the
   * vehicle's sticks with no way to let go of them.
   *
   * @returns true when refused
   */
  private refused(): boolean {
    const why = this.isAborted() ? 'aborted' : (this.conn.closing ? 'closed' : '')
    if (why !== '') {
      this.why = why
      void this.end(why)
    }

    return why !== ''
  }

  /**
   * Whether the run of `mine` is the one running.
   *
   * @param mine the run's epoch
   * @returns true while it runs
   */
  private current(mine: number): boolean {
    return this.running && this.epoch === mine
  }

  /**
   * Sends a frame every period, on a schedule: the n-th at start + n * period, so the rate does not sag by the time
   * a round
   * takes. A timer that fires late (they do, by several ms) is made up for by the next one firing sooner, so the rate
   * holds; but never sooner than half a period after the frame before (no burst), and a round more than three periods
   * late starts the schedule again from itself.
   *
   * @param mine the run's epoch
   */
  private async loop(mine: number): Promise<void> {
    const schedule = { due: this.now() }
    while (this.current(mine)) {
      // eslint-disable-next-line no-await-in-loop -- one frame after the other
      await this.round(mine, schedule)
    }
  }

  /**
   * One round of the loop: a frame, then the wait for the next.
   *
   * @param mine the run's epoch
   * @param schedule when the frame is due
   * @param schedule.due when the frame is due (ms on the clock)
   */
  private async round(mine: number, schedule: { due: number }): Promise<void> {
    const began = this.now()
    const p = this.periodMs
    if (began - schedule.due > 3 * p || began < schedule.due - p) {
      schedule.due = began
    }
    await this.tick()

    if (!this.current(mine)) {
      return
    }
    const at = this.now()
    schedule.due = Math.min(Math.max(schedule.due + p, began + Math.floor(p / 2)), at + p)
    await this.nap(Math.max(schedule.due - at, 0))
  }

  /**
   * The time on the monotonic clock.
   *
   * @returns ms
   */
  private now(): number {
    return this.clock()
  }

  /**
   * Waits `ms`; an abort of the wait is the end of it, not an error.
   *
   * @param ms how long
   */
  private async nap(ms: number): Promise<void> {
    try {
      await delay(ms)
    } catch {
      // the end of the wait
    }
  }

  /**
   * One round: the sender releases when `set` was not called in time (or the clock went back), else it sends the
   * frame.
   */
  private async tick(): Promise<void> {
    const elapsed = this.now() - this.lastSetAt
    if (!(elapsed >= 0 && elapsed <= this.silenceMs)) {
      await this.end('silent')

      return
    }
    if (this.fresh) {
      await this.sendFrame()
    }
  }

  /** Sends what is set, and takes it as what the vehicle was told once written. */
  private async sendFrame(): Promise<void> {
    const snap = [...this.values]
    const m = this.frame(snap, false)
    const mine = this.epoch
    this.noteSpacing(this.now())

    if (await this.write(m, mine)) {
      this.sent += 1

      if (this.epoch === mine) {
        this.told.splice(0, OVERRIDE_CHANNELS, ...snap)
      }
    }
  }

  /**
   * Notes when a frame of pulses started, and the least time between two.
   *
   * @param at when (ms)
   */
  private noteSpacing(at: number): void {
    if (this.lastFrameAt >= 0 && (this.closestMs < 0 || at - this.lastFrameAt < this.closestMs)) {
      this.closestMs = at - this.lastFrameAt
    }
    this.lastFrameAt = at
  }

  /**
   * Stops sending and sends ONE release frame (when a frame of pulses may have gone out since the last release).
   * Safe to
   * call again. It does not throw: a release that cannot be written is tried again, and `releaseFailed` says it was
   * given
   * up.
   */
  async release(): Promise<void> {
    await this.end('released')
  }

  /**
   * Stops sending, forgets what was set, and releases when a release is owed; records why.
   *
   * @param reason why
   */
  private async end(reason: string): Promise<void> {
    const was = this.running
    this.running = false

    if (was) {
      this.why = reason
      this.epoch += 1
    }
    this.forget()
    await this.settleRelease()
    this.unhookIfStopped()
  }

  /** Releases when a release is owed and none is under way; else waits for the one under way, if any. */
  private async settleRelease(): Promise<void> {
    await (this.owed && !this.releasing ? this.releaseNow() : this.joinRelease())
  }

  /**
   * The connection need not tell this sender that it closes any more, once the release is written or given up (a
   * sender
   * that is started again hooks itself up again).
   */
  private unhookIfStopped(): void {
    if (!this.running) {
      const off = this.unhook
      this.unhook = null
      off?.()
    }
  }

  /** Starts the release, and waits for it. */
  private async releaseNow(): Promise<void> {
    this.releasing = true
    const mine = this.epoch
    const work = this.letGo(mine)
    this.inFlight = work
    await work

    if (this.epoch === mine) {
      this.releasing = false
    }
  }

  /**
   * Waits for a release under way (a silent end, or `release()` not awaited): this call is done when that one is, so
   * that
   * whoever waits for this one (the connection's `shutdown`) does not close the stream under the frame.
   */
  private async joinRelease(): Promise<void> {
    if (this.releasing && this.inFlight !== null) {
      await this.inFlight
    }
  }

  /**
   * Writes the release frame, again (a period later) when the write fails, up to `RELEASE_TRIES` times. It gives up
   * quietly
   * when a new `start` came meanwhile (`mine` is no longer the epoch): the release of the run before must not land
   * on the
   * pulses of this one.
   *
   * @param mine the epoch it releases
   */
  private async letGo(mine: number): Promise<void> {
    this.releaseFailed = false
    let outcome: ReleaseTry = 'failed'
    for (let i = 0; i < RELEASE_TRIES && outcome === 'failed'; i++) {
      // eslint-disable-next-line no-await-in-loop -- one try after the other
      outcome = await this.releaseTry(mine, i)
    }

    if (outcome === 'failed') {
      this.giveUp(mine)
    }
  }

  /**
   * One try of the release.
   *
   * @param mine the epoch it releases
   * @param i which try (from 0)
   * @returns how it went
   */
  private async releaseTry(mine: number, i: number): Promise<ReleaseTry> {
    if (this.epoch !== mine) {
      return 'stale'
    }
    if (await this.write(this.frame(this.values, true), -1)) {
      this.paid(mine)

      return 'written'
    }
    if (i + 1 < RELEASE_TRIES) {
      await this.nap(this.periodMs)
    }

    return 'failed'
  }

  /**
   * A release was written: nothing is owed (unless a new start came while the write was out: its pulses are owed a
   * release, this one does not pay it).
   *
   * @param mine the epoch it released
   */
  private paid(mine: number): void {
    this.released += 1

    if (this.epoch === mine) {
      this.owed = false
      this.told.fill(NO_OVERRIDE)
    }
  }

  /**
   * The release was given up.
   *
   * @param mine the epoch it released
   */
  private giveUp(mine: number): void {
    if (this.epoch === mine) {
      this.releaseFailed = true
    }
  }

  /** What was set is gone: `start` needs a new `set`. */
  private forget(): void {
    this.fresh = false
    this.values.fill(NO_OVERRIDE)
  }

  /** Waits until no write is out. */
  private async waitTurn(): Promise<void> {
    while (this.writing) {
      // eslint-disable-next-line no-await-in-loop -- one look after the other
      await this.nap(1)
    }
  }

  /**
   * Whether a frame of pulses (`mine` is not -1) belongs to a run that has ended, or the connection is closing.
   *
   * @param mine the frame's epoch, -1 for a release
   * @returns true when it must not be written
   */
  private stale(mine: number): boolean {
    return mine >= 0 && (this.epoch !== mine || this.conn.closing)
  }

  /**
   * Writes `m`, one write at a time (a frame already being written cannot be recalled, so the next waits for it).
   * `mine`
   * is the epoch of a frame of pulses, which is not written at all when the run it belongs to has ended by the time
   * its
   * turn comes: after an end nothing but a release is ever written. A release is `-1`.
   *
   * @param m the frame
   * @param mine its epoch, or -1 for a release
   * @returns whether it was written
   */
  private async write(m: RcChannelsOverride, mine: number): Promise<boolean> {
    // no await when no write is out: the frame starts at once, as in Pikoc (the release a close hook starts is written
    // before the stream closes)
    if (this.writing) {
      await this.waitTurn()
    }

    if (this.stale(mine)) {
      return false
    }
    this.writing = true
    // a frame of pulses that fails to be written may still have reached the vehicle: the release is owed from here
    this.owed ||= mine >= 0

    return this.writeNow(m)
  }

  /**
   * Sends `m`, counting a failure; ends the write.
   *
   * @param m the frame
   * @returns whether it was written
   */
  private async writeNow(m: RcChannelsOverride): Promise<boolean> {
    try {
      await this.conn.send(m)

      return true
    } catch {
      this.failed += 1

      return false
    } finally {
      this.writing = false
    }
  }

  /**
   * RC_CHANNELS_OVERRIDE for the vehicle: `now` as pulses (a channel that was a pulse in `told` and is not now is
   * released), or all release values.
   *
   * @param now the pulses
   * @param letGo true for the release frame
   * @returns the message
   */
  private frame(now: number[], letGo: boolean): RcChannelsOverride {
    const m = new RcChannelsOverride()
    m.targetSystem = this.target.system
    m.targetComponent = this.target.component
    const v = (i: number): number => (letGo ? releaseValue(i) : wireOf(i, now, this.told))
    Object.assign(m, Object.fromEntries(Array.from({ length: OVERRIDE_CHANNELS }, (_, i) => [`chan${i + 1}Raw`, v(i)])))
    m.chan17Raw = IGNORE
    m.chan18Raw = IGNORE

    return m
  }
}
