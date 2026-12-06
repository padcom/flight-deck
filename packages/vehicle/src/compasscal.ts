// The compass (magnetometer) calibration, as a ground station asks for it (ArduPilot:
// libraries/AP_Compass/AP_Compass_Calibration.cpp `handle_mag_cal_command`, `send_mag_cal_progress`,
// `send_mag_cal_report`; libraries/AP_Compass/CompassCalibrator.h for the states):
//  - MAV_CMD_DO_START_MAG_CAL: param1 the compasses (a bit for each, 0 for all), param2 retry on failure, param3
//    AUTOSAVE (the vehicle keeps the result by itself when it succeeds), param4 delay in seconds before it starts,
//    param5 reboot when done. It is refused (FAILED, "Disarm to allow compass calibration") while armed. The ack comes
//    at once, and the calibration runs on the vehicle: the user turns the vehicle round, every way, while the vehicle
//    says how far it is.
//  - MAG_CAL_PROGRESS for each compass that runs, at the vehicle's stream rate: status (WAITING_TO_START,
//    RUNNING_STEP_ONE, RUNNING_STEP_TWO), the attempt, completion_pct and completion_mask (80 bits, 10 bytes: the
//    sections of a sphere around the vehicle that have samples, for drawing it lit), and the mask of the compasses that
//    calibrate.
//  - MAG_CAL_REPORT for each compass that is done, SUCCESS or a failure (FAILED, bad orientation, radius, offsets,
//    diagonal scaling, residuals), with fitness, offsets, diagonals, off-diagonals and orientation. The vehicle repeats
//    it until the calibration is accepted or cancelled. `autosaved` says it kept the result (only when asked to:
//    param3).
//  - MAV_CMD_DO_ACCEPT_MAG_CAL (param1 the compasses, 0 for all) keeps the result: the offsets are written to
//    COMPASS_OFS*, and the new values are used after a reboot. MAV_CMD_DO_CANCEL_MAG_CAL (param1, 0 for all) stops a
//    calibration and drops a result not accepted; the vehicle acks it ACCEPTED.
//  - What accepting keeps (a page must say so before it accepts): not only the offsets but the diagonals, the
//    off-diagonals and the scale factor of each compass, and, when the vehicle's COMPASS_AUTO_ROT is 2 or more, the
//    orientation of the compass the calibration found (the report's `oldOrientation` and `newOrientation`: show both
//    before accepting).
//  - A start with the mask 0 (all compasses) first makes the vehicle SAVE the removal of a compass that is missing from
//    its priority list (COMPASS_PRIO*_ID). So "nothing is kept unless accepted" holds for the calibration, not for that
//    housekeeping.
//  - `run` ends, with no cancel, when every compass has reported. The vehicle goes on repeating the reports until the
//    result is accepted or cancelled, or the vehicle reboots: a caller that leaves after `run` MUST cancel (`cancel`),
//    or accept. `calibration` does.
//  - A compass id is 0 to 7: a progress or a report with a bigger one (the vehicle's byte, used as it came it would
//    shift out of range) is not taken for an event.
//  - The vehicle sends MAG_CAL_PROGRESS and MAG_CAL_REPORT in its stream EXTRA3 (SR*_EXTRA3,
//    libraries/GCS_MAVLink/GCS_MAVLink_Parameters.cpp), which a link made by a ground station may not have at a rate:
//    ask for both (message ids 191 and 192) with `TelemetryRates` (or MAV_CMD_SET_MESSAGE_INTERVAL) before the
//    calibration, or nothing comes and the run ends `silent`.
//  - Nothing is kept unless the ground station accepts (or asked for autosave): `autosave` is off unless the options
//    say so. A calibration that is left (the page is closed, the link drops) is cancelled: `calibration` and `run`
//    cancel it on every exit.
import {
  ArdupilotmegaMavCmd as ApmCmd, MagCalProgress, MagCalReport, MavLinkError, MavResult, type MavLinkConnection,
  type Received,
} from '@flight-deck/mavlink'
import { CommandCall, type ParamOptions, type Target, from } from './operations'

/** The names of the states. */
const STATUS_NAMES = [
  'NOT_STARTED',
  'WAITING_TO_START',
  'RUNNING_STEP_ONE',
  'RUNNING_STEP_TWO',
  'SUCCESS',
  'FAILED',
  'FAILED_ORIENTATION',
  'FAILED_RADIUS',
  'FAILED_OFFSETS',
  'FAILED_DIAG_SCALING',
  'FAILED_RESIDUALS_HIGH',
]

/**
 * The states of a compass calibrator (the `cal_status` of both messages). ArduPilot has more than the dialect's
 * MAG_CAL_STATUS.
 */
export const CompassStatus = {
  /** Not started. */
  NOT_STARTED: 0,
  /** Waiting to start. */
  WAITING_TO_START: 1,
  /** Running, step one. */
  RUNNING_STEP_ONE: 2,
  /** Running, step two. */
  RUNNING_STEP_TWO: 3,
  /** Succeeded. */
  SUCCESS: 4,
  /** Failed. */
  FAILED: 5,
  /** Failed: a bad orientation. */
  FAILED_ORIENTATION: 6,
  /** Failed: the radius. */
  FAILED_RADIUS: 7,
  /** Failed: the offsets. */
  FAILED_OFFSETS: 8,
  /** Failed: the diagonal scaling. */
  FAILED_DIAG_SCALING: 9,
  /** Failed: the residuals are too high. */
  FAILED_RESIDUALS_HIGH: 10,

  /**
   * Whether the calibration is still going on in `value`.
   *
   * @param value the status
   * @returns true while it runs
   */
  isRunning(value: number): boolean {
    return value >= 1 && value <= 3
  },

  /**
   * Whether `value` is the end of a calibration (it succeeded or failed).
   *
   * @param value the status
   * @returns true at the end
   */
  isDone(value: number): boolean {
    return value >= 4 && value <= 10
  },

  /**
   * The name of `value`.
   *
   * @param value the status
   * @returns its name (`SUCCESS` ...), or null for a number that is none
   */
  nameOf(value: number): string | null {
    return Number.isInteger(value) ? STATUS_NAMES[value] ?? null : null
  },
} as const

/** How a compass calibration is asked for. */
export interface CompassOptions {
  /** The compasses to calibrate, a bit for each (0 or unset: all). */
  mask?: number
  /** Start again by itself when an attempt fails. */
  retry?: boolean
  /** Let the vehicle keep the result when it succeeds. OFF unless asked. */
  autosave?: boolean
  /** Seconds the vehicle waits before it starts. */
  delayS?: number
  /** Let the vehicle reboot when it is done. */
  autoreboot?: boolean
}

/** How far a compass is. */
export interface CompassProgress {
  /** The compass. */
  compassId: number
  /** The compasses that calibrate, a bit for each. */
  calMask: number
  /** `CompassStatus`. */
  status: number
  /** Which attempt. */
  attempt: number
  /** How far (%). */
  completionPct: number
  /** The 80 bits (10 bytes) of the sections of the sphere that have samples. */
  completionMask: number[]
  /** The direction of the vehicle for display (body frame). */
  direction: number[]
}

/** What a compass calibration came to for one compass. */
export interface CompassReport {
  /** The compass. */
  compassId: number
  /** The compasses that calibrate, a bit for each. */
  calMask: number
  /** `CompassStatus`: SUCCESS, or why not. */
  status: number
  /** Whether the vehicle kept the result by itself (it was asked to). */
  autosaved: boolean
  /** The RMS milligauss residuals. */
  fitness: number
  /** The offsets (x, y, z). */
  offsets: number[]
  /** The diagonals (x, y, z). */
  diagonals: number[]
  /** The off-diagonals (x, y, z). */
  offDiagonals: number[]
  /** How sure the vehicle is of the orientation. */
  orientationConfidence: number
  /** The orientation before. */
  oldOrientation: number
  /** The orientation found. */
  newOrientation: number
  /** The field radius correction factor. */
  scaleFactor: number
}

/** A progress or a report: the one that is not null. */
export interface CompassEvent {
  /** A progress, or null. */
  progress: CompassProgress | null
  /** A report, or null. */
  report: CompassReport | null
}

/** What `run` came to. */
export interface CompassRun {
  /** The compasses that were reported, the last report of each. */
  reports: CompassReport[]
  /** Whether every compass that calibrated was reported SUCCESS (nothing is accepted: see `accept`). */
  ok: boolean
  /**
   * Why it is not over: `""` (all reported), `refused` (the vehicle did not start; `result` is what it said), `stopped`
   * (the caller stopped it, and the vehicle was told to cancel), `silent` (nothing from the vehicle in time, and it was told
   * to cancel).
   */
  reason: string
  /** MAV_RESULT of the command that started it. */
  result: number
}

/** The most compasses a vehicle has: the ids are 0 to 7 (the masks are a byte). */
export const MAX_COMPASSES = 8

/**
 * The progress `m` says, as a value.
 *
 * @param m the message
 * @returns the progress
 */
export function progressOf(m: MagCalProgress): CompassProgress {
  return {
    compassId: m.compassId, calMask: m.calMask, status: m.calStatus, attempt: m.attempt, completionPct: m.completionPct,
    completionMask: [...m.completionMask], direction: [m.directionX, m.directionY, m.directionZ],
  }
}

/**
 * The report `m` says, as a value.
 *
 * @param m the message
 * @returns the report
 */
export function reportOf(m: MagCalReport): CompassReport {
  return {
    compassId: m.compassId,
    calMask: m.calMask,
    status: m.calStatus,
    autosaved: m.autosaved !== 0,
    fitness: m.fitness,
    offsets: [m.ofsX, m.ofsY, m.ofsZ],
    diagonals: [m.diagX, m.diagY, m.diagZ],
    offDiagonals: [m.offdiagX, m.offdiagY, m.offdiagZ],
    orientationConfidence: m.orientationConfidence,
    oldOrientation: m.oldOrientation,
    newOrientation: m.newOrientation,
    scaleFactor: m.scaleFactor,
  }
}

/**
 * How many bits of a byte are set.
 *
 * @param b the byte
 * @returns the count
 */
function bitsSet(b: number): number {
  let n = 0
  for (let v = b & 0xFF; v !== 0; v >>= 1) {
    n += v & 1
  }

  return n
}

/**
 * How many sections of the sphere a completion mask holds samples in (of 80).
 *
 * @param mask the mask
 * @returns the count
 */
export function sectionsLit(mask: number[]): number {
  return mask.reduce((n, b) => n + bitsSet(b), 0)
}

/**
 * Whether bit `section` (0 to 79) of a completion mask is lit.
 *
 * @param mask the mask
 * @param section the section
 * @returns true when it is
 */
export function sectionLit(mask: number[], section: number): boolean {
  const b = section < 0 ? undefined : mask[Math.floor(section / 8)]

  return b !== undefined && ((b >> (section % 8)) & 1) !== 0
}

/**
 * The last report of each compass: a report that comes again (the vehicle repeats it) takes the place of the one before.
 *
 * @param reports the reports
 * @param r the report
 */
function keep(reports: CompassReport[], r: CompassReport): void {
  const i = reports.findIndex(x => x.compassId === r.compassId)
  if (i < 0) {
    reports.push(r)
  } else {
    reports[i] = r
  }
}

/**
 * Whether every compass in `mask` has a report.
 *
 * @param reports the reports
 * @param mask the compasses, a bit for each
 * @returns true when they all have
 */
function covers(reports: CompassReport[], mask: number): boolean {
  const have = reports.filter(r => r.compassId < MAX_COMPASSES).reduce((h, r) => h | (1 << r.compassId), 0)

  return (mask & have) === mask
}

/**
 * Whether a message is a MAG_CAL_PROGRESS or MAG_CAL_REPORT from the vehicle, for a compass id that is one.
 *
 * @param r the message
 * @param target the vehicle
 * @returns true when it is
 */
function isEvent(r: Received, target: Target): boolean {
  const m = r.message

  return from(r, target) && (m instanceof MagCalProgress || m instanceof MagCalReport) && m.compassId < MAX_COMPASSES
}

/**
 * A message as an event.
 *
 * @param m the message
 * @returns the event, or null for another message
 */
function eventOf(m: Received['message']): CompassEvent | null {
  if (m instanceof MagCalProgress) {
    return { progress: progressOf(m), report: null }
  }

  return m instanceof MagCalReport ? { progress: null, report: reportOf(m) } : null
}

/**
 * The compasses of the options.
 *
 * @param o the options
 * @returns the mask (0: all)
 */
function maskOf(o: CompassOptions): number {
  return o.mask ?? 0
}

/** What went wrong, kept until the vehicle is told to cancel. */
type Failure = { error: unknown } | null

/** A run under way. */
interface RunState {
  /** How it was asked for. */
  options: CompassOptions
  /**
   * Told of each progress.
   *
   * @param p the progress
   * @returns false to stop
   */
  onProgress: (p: CompassProgress) => boolean
  /** How long the vehicle may be silent (ms). */
  waitMs: number
  /** The last report of each compass. */
  reports: CompassReport[]
  /** The compasses that calibrate, as the vehicle says. */
  expected: number
  /** The MAV_RESULT of the start. */
  result: number
  /** Why it ended (see `CompassRun`). */
  reason: string
}

/**
 * Takes a progress in.
 *
 * @param s the run
 * @param p the progress
 * @returns `stopped` when the caller stopped, else null to go on
 */
function progressed(s: RunState, p: CompassProgress): string | null {
  s.expected |= p.calMask

  return s.onProgress(p) ? null : 'stopped'
}

/**
 * Takes a report in.
 *
 * @param s the run
 * @param r the report
 * @returns "" when every compass has reported, else null to go on
 */
function reported(s: RunState, r: CompassReport): string | null {
  s.expected |= r.calMask
  keep(s.reports, r)

  return covers(s.reports, s.expected) ? '' : null
}

/**
 * Notes how a run ended.
 *
 * @param s the run
 * @param result the MAV_RESULT of the start
 * @param reason why it ended
 */
function finish(s: RunState, result: number, reason: string): void {
  s.result = result
  s.reason = reason
}

/**
 * Whether every compass reported SUCCESS.
 *
 * @param reports the reports
 * @returns true when there are some and all succeeded
 */
function succeeded(reports: CompassReport[]): boolean {
  return reports.length > 0 && reports.every(r => r.status === CompassStatus.SUCCESS)
}

/** The compass calibration of a vehicle. `conn.run()` must be running. */
export class CompassCalibration {
  private readonly quick: CommandCall
  private readonly timeoutMs: number
  private readonly signal: AbortSignal | null
  /** Whether the last end of a calibration could not tell the vehicle to cancel (it may still be calibrating). */
  cancelFailed = false

  /**
   * A compass calibration.
   *
   * @param conn the connection
   * @param target the vehicle
   * @param options how long to wait for an ack (`timeoutMs`, default 1000) and a signal; `retries` is ignored: always 0
   */
  constructor(private readonly conn: MavLinkConnection, private readonly target: Target, options: ParamOptions = {}) {
    const { timeoutMs, signal } = { timeoutMs: 1000, signal: null, ...options }
    this.timeoutMs = timeoutMs
    this.signal = signal
    this.quick = new CommandCall(conn, target, { timeoutMs, retries: 0, signal })
  }

  /**
   * Asks the vehicle to calibrate (see `CompassOptions`; nothing is kept unless `autosave`).
   *
   * @param o how
   * @returns the MAV_RESULT, FAILED while armed
   */
  start(o: CompassOptions = {}): Promise<number> {
    const s = { mask: 0, retry: false, autosave: false, delayS: 0, autoreboot: false, ...o }

    const params = [s.mask, Number(s.retry), Number(s.autosave), s.delayS, Number(s.autoreboot)]

    return this.quick.run(ApmCmd.DO_START_MAG_CAL, params)
  }

  /**
   * Keeps the result of the compasses in `mask`: the vehicle writes the offsets; they are used after a reboot.
   *
   * @param mask the compasses (0: all)
   * @returns the MAV_RESULT
   */
  accept(mask = 0): Promise<number> {
    return this.quick.run(ApmCmd.DO_ACCEPT_MAG_CAL, [mask])
  }

  /**
   * Stops the calibration of the compasses in `mask` and drops a result that was not accepted.
   *
   * @param mask the compasses (0: all)
   * @returns the MAV_RESULT
   */
  cancel(mask = 0): Promise<number> {
    return this.quick.run(ApmCmd.DO_CANCEL_MAG_CAL, [mask])
  }

  /**
   * The next progress or report of the vehicle. An abort is not a silence: it is an `ABORTED` MavLinkError, which ends
   * the run as an error, so that the vehicle is told to cancel.
   *
   * @param timeoutMs how long to wait
   * @returns the event, or null when there is none in `timeoutMs`
   */
  async next(timeoutMs: number): Promise<CompassEvent | null> {
    const r = await this.conn.waitFor(x => isEvent(x, this.target), timeoutMs, this.signal)

    return r === null ? this.silence() : eventOf(r.message)
  }

  /**
   * Throws an `ABORTED` MavLinkError when a wait ended by an abort (an abort is not a silence).
   *
   * @returns null (a silence)
   */
  private silence(): null {
    if (this.signal?.aborted) {
      throw new MavLinkError('ABORTED', 'the compass calibration was cancelled')
    }

    return null
  }

  /**
   * The calibration as a whole, for a caller that is a page: the vehicle is told to start, `work` runs (it reads `next`,
   * shows it, and accepts or cancels as the user says), and the vehicle is told to CANCEL however that ends: `work`
   * returns, it throws, it is aborted (the signal), or the start was not answered (it may have started). A calibration
   * that was not accepted is dropped: nothing is kept by this. The cancel is sent without the abort signal, and again
   * once when it is not answered; if that fails too, `cancelFailed` is set. A start that the vehicle refuses is thrown as
   * `REFUSED` (and `work` does not run). What went wrong in the start or in `work` is thrown after the cancel; a cancel
   * that failed is thrown when nothing else went wrong.
   *
   * @param o how it is asked for
   * @param work what runs while it calibrates
   */
  async calibration(o: CompassOptions, work: () => Promise<void>): Promise<void> {
    this.cancelFailed = false
    const failure = await this.withStart(o, work)
    const cancelled = await this.cancelOnExit(maskOf(o))
    if (failure !== null) {
      throw failure.error
    }
    if (cancelled !== '') {
      throw new MavLinkError(
        cancelled,
        'the vehicle did not answer the end of the compass calibration: it may still be calibrating',
      )
    }
  }

  /**
   * Starts the calibration and runs `work`.
   *
   * @param o how it is asked for
   * @param work what runs while it calibrates
   * @returns what went wrong, or null
   */
  private async withStart(o: CompassOptions, work: () => Promise<void>): Promise<Failure> {
    try {
      const started = await this.start(o)
      if (started !== MavResult.ACCEPTED) {
        throw new MavLinkError('REFUSED', `the vehicle did not start the compass calibration (MAV_RESULT ${started})`)
      }
      await work()

      return null
    } catch (error) {
      return { error }
    }
  }

  /**
   * One cancel.
   *
   * @param calls what sends it
   * @param mask the compasses
   * @returns whether the vehicle answered
   */
  private async cancelOnce(calls: CommandCall, mask: number): Promise<boolean> {
    try {
      await calls.run(ApmCmd.DO_CANCEL_MAG_CAL, [mask])

      return true
    } catch {
      return false
    }
  }

  /**
   * Tells the vehicle to cancel, with one more try. Not stopped by the abort signal.
   *
   * @param mask the compasses
   * @returns "" when it answered, else `TIMEOUT`
   */
  private async cancelOnExit(mask: number): Promise<string> {
    const calls = new CommandCall(this.conn, this.target, { timeoutMs: this.timeoutMs, retries: 0 })
    let answered = false
    for (let attempt = 0; attempt < 2 && !answered; attempt++) {
      // eslint-disable-next-line no-await-in-loop -- one try after the other
      answered = await this.cancelOnce(calls, mask)
    }

    if (!answered) {
      this.cancelFailed = true

      return 'TIMEOUT'
    }

    return ''
  }

  /**
   * The whole run, as far as the reports: starts, tells `onProgress` of each progress (it returns false to stop: the user
   * left), and ends with the report of every compass that calibrated. NOTHING IS ACCEPTED (use `accept` for the compasses
   * that the user chose, or `cancel` to drop the reports). The vehicle is told to cancel when this stops early (`stopped`,
   * `silent`, an error).
   *
   * @param o how it is asked for
   * @param onProgress told of each progress; false stops
   * @param waitMs how long the vehicle may be silent
   * @returns how it went
   */
  async run(o: CompassOptions, onProgress: (p: CompassProgress) => boolean, waitMs = 30_000): Promise<CompassRun> {
    const s: RunState = { options: o, onProgress, waitMs, reports: [], expected: 0, result: MavResult.ACCEPTED, reason: '' }
    const failure = await this.startAndCollect(s)
    if (s.reason !== 'refused') {
      await this.endRun(s, failure)
    }

    return { reports: s.reports, ok: succeeded(s.reports) && s.reason === '', reason: s.reason, result: s.result }
  }

  /**
   * Starts and reads to the reports.
   *
   * @param s the run
   * @returns what went wrong, or null
   */
  private async startAndCollect(s: RunState): Promise<Failure> {
    try {
      const result = await this.start(s.options)
      const reason = result === MavResult.ACCEPTED ? await this.collect(s) : 'refused'
      finish(s, result, reason)

      return null
    } catch (error) {
      return { error }
    }
  }

  /**
   * Tells the vehicle to cancel when the run stopped early, and throws what went wrong.
   *
   * @param s the run
   * @param failure what went wrong, or null
   */
  private async endRun(s: RunState, failure: Failure): Promise<void> {
    if (failure !== null || s.reason !== '') {
      await this.cancelOnExit(maskOf(s.options))
    }
    if (failure !== null) {
      throw failure.error
    }
  }

  /**
   * Reads events until every compass that calibrates has reported.
   *
   * @param s the run
   * @returns "" then, `stopped` or `silent` when it stopped
   */
  private async collect(s: RunState): Promise<string> {
    let reason: string | null = null
    while (reason === null) {
      // eslint-disable-next-line no-await-in-loop -- one event after the other
      reason = await this.collectOne(s)
    }

    return reason
  }

  /**
   * Reads one event.
   *
   * @param s the run
   * @returns why it ends, or null to go on
   */
  private async collectOne(s: RunState): Promise<string | null> {
    const e = await this.next(s.waitMs)
    if (e === null) {
      return 'silent'
    }
    if (e.progress !== null) {
      return progressed(s, e.progress)
    }

    return e.report === null ? null : reported(s, e.report)
  }
}
