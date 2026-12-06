// The onboard compass calibration as the UI runs it (packages/vehicle compasscal.ts has the protocol): the vehicle is asked
// for MAG_CAL_PROGRESS and MAG_CAL_REPORT (they are in its EXTRA3 stream, which a link may not have at a rate), then to
// start every compass; its progress per compass and the reports are told to the listener as they come, and once every
// compass that calibrates has reported, the user accepts (the vehicle keeps the result, used after a reboot) or cancels.
// A calibration that is left (cancelled, the vehicle silent, the link gone) is cancelled on the vehicle, so nothing is kept
// that was not accepted.
import type { CompassCalCompass, CompassCalReport, CompassCalState, ControlOutcome } from '@flight-deck/contract'
import { MagCalProgress, MagCalReport, MavCmd, MavResult, type MavLinkConnection } from '@flight-deck/mavlink'
import {
  CommandCall, CompassCalibration, type CompassEvent, type CompassProgress, type CompassReport, CompassStatus, MAX_COMPASSES,
  type Target,
} from '@flight-deck/vehicle'
import { DONE, answerOf, outcomeOfResult, refusal } from './outcomes'

/** No compass calibration. */
export const COMPASS_IDLE: CompassCalState = { phase: 'idle', compasses: [] }

/** How long the vehicle may say nothing of the calibration before it is taken for lost (ms). */
export const COMPASS_SILENCE_MS = 30_000

/** How often the vehicle is asked to send the progress and the reports (µs: 10 Hz). */
const EVENT_INTERVAL_US = 100_000

/**
 * Whether a calibration runs in a state (it is to be accepted or cancelled).
 *
 * @param state the state
 * @returns true while it runs
 */
export function compassRunning(state: CompassCalState): boolean {
  return state.phase === 'running' || state.phase === 'reported'
}

/**
 * The name of a calibrator's state.
 *
 * @param status the number
 * @returns its name
 */
function statusName(status: number): string {
  return CompassStatus.nameOf(status) ?? `${status}`
}

/**
 * A report as the UI has it.
 *
 * @param r the report
 * @returns it
 */
function reportFor(r: CompassReport): CompassCalReport {
  return {
    ok: r.status === CompassStatus.SUCCESS, status: statusName(r.status), fitness: r.fitness, offsets: r.offsets,
    diagonals: r.diagonals, offDiagonals: r.offDiagonals, scaleFactor: r.scaleFactor, oldOrientation: r.oldOrientation,
    newOrientation: r.newOrientation, autosaved: r.autosaved,
  }
}

/**
 * The compasses with one changed (or added), in id order.
 *
 * @param compasses the compasses
 * @param changed the one
 * @returns the list
 */
function withCompass(compasses: CompassCalCompass[], changed: CompassCalCompass): CompassCalCompass[] {
  return [...compasses.filter(c => c.id !== changed.id), changed].sort((a, b) => a.id - b.id)
}

/** A compass calibration that runs. */
export class CompassRun {
  private current: CompassCalState = { phase: 'running', compasses: [] }
  private readonly abort = new AbortController()
  /** For the commands. */
  private readonly commands: CompassCalibration
  /** For the vehicle's progress and reports (stopped by `cancel`). */
  private readonly watch: CompassCalibration
  /** The compasses that calibrate, a bit each, as the vehicle says. */
  private expected = 0
  /** Whether it is left (cancelled, accepted, failed): nothing more is read. */
  private over = false

  /**
   * A calibration of the vehicle, not started.
   *
   * @param parts the connection and the vehicle
   * @param parts.conn the connection
   * @param parts.target the vehicle
   * @param tell told of each change
   * @param silenceMs how long the vehicle may say nothing
   */
  constructor(
    private readonly parts: { conn: MavLinkConnection, target: Target },
    private readonly tell: (s: CompassCalState) => void,
    readonly silenceMs = COMPASS_SILENCE_MS,
  ) {
    this.commands = new CompassCalibration(parts.conn, parts.target)
    this.watch = new CompassCalibration(parts.conn, parts.target, { signal: this.abort.signal })
  }

  /**
   * Where it is.
   *
   * @returns the state
   */
  state(): CompassCalState {
    return this.current
  }

  /**
   * Asks the vehicle for the progress and the reports, then to start, and follows it once it started.
   *
   * @returns how the start went
   */
  async start(): Promise<ControlOutcome> {
    this.set(this.current)
    await this.askForEvents()
    const result = await answerOf(() => this.commands.start({}))
    if (this.over) {
      return refusal('cal.reason.cancelled')
    }
    if (result !== MavResult.ACCEPTED) {
      this.fail('cal.reason.notStarted')

      return outcomeOfResult(result)
    }
    void this.follow()

    return DONE
  }

  /**
   * Keeps the result.
   *
   * @returns how the vehicle took it
   */
  async accept(): Promise<ControlOutcome> {
    if (this.current.phase !== 'reported') {
      return refusal('cal.reason.notReported')
    }
    const result = await answerOf(() => this.commands.accept(0))
    if (result === MavResult.ACCEPTED) {
      this.over = true
      this.set({ phase: 'accepted', compasses: this.current.compasses })
    }

    return outcomeOfResult(result)
  }

  /**
   * Stops it, and tells the vehicle to drop what it has not kept.
   *
   * @returns how the vehicle took the cancel
   */
  async cancel(): Promise<ControlOutcome> {
    this.over = true
    this.abort.abort()

    return outcomeOfResult(await answerOf(() => this.commands.cancel(0)))
  }

  /** Asks for MAG_CAL_PROGRESS and MAG_CAL_REPORT at 10 Hz; a vehicle that does not take it may send them anyway. */
  private async askForEvents(): Promise<void> {
    const call = new CommandCall(this.parts.conn, this.parts.target, { timeoutMs: 500, retries: 0 })
    for (const id of [MagCalProgress.MSG_ID, MagCalReport.MSG_ID]) {
      // eslint-disable-next-line no-await-in-loop -- one command at a time (an ack says no more than its command)
      await answerOf(() => call.run(MavCmd.SET_MESSAGE_INTERVAL, [id, EVENT_INTERVAL_US]))
    }
  }

  /** Reads the progress and the reports until every compass has reported. */
  private async follow(): Promise<void> {
    try {
      while (!this.over && this.current.phase === 'running') {
        // eslint-disable-next-line no-await-in-loop -- one event after the other
        this.heard(await this.watch.next(this.silenceMs))
      }
    } catch {
      // Aborted: cancelled, nothing more to say.
    }
  }

  /**
   * Takes an event in.
   *
   * @param e the event, null for nothing in time
   */
  private heard(e: CompassEvent | null): void {
    if (this.over) {
      return
    }
    if (e === null) {
      this.silent()
    } else if (e.progress === null) {
      this.reported(e.report!)
    } else {
      this.progressed(e.progress)
    }
  }

  /** The vehicle said nothing in time: it is told to cancel, and the calibration failed. */
  private silent(): void {
    void this.cancel()
    this.fail('cal.reason.silent')
  }

  /**
   * A compass says how far it is.
   *
   * @param p the progress
   */
  private progressed(p: CompassProgress): void {
    this.expected |= p.calMask
    const before = this.current.compasses.find(c => c.id === p.compassId)
    const compass = { id: p.compassId, status: statusName(p.status), pct: p.completionPct, report: before?.report ?? null }
    this.set({ phase: 'running', compasses: withCompass(this.current.compasses, compass) })
  }

  /**
   * A compass is done.
   *
   * @param r the report
   */
  private reported(r: CompassReport): void {
    this.expected |= r.calMask
    const compass = { id: r.compassId, status: statusName(r.status), pct: 100, report: reportFor(r) }
    const compasses = withCompass(this.current.compasses, compass)
    const have = compasses.filter(c => c.report !== null && c.id < MAX_COMPASSES).reduce((m, c) => m | (1 << c.id), 0)
    this.set({ phase: (this.expected & have) === this.expected ? 'reported' : 'running', compasses })
  }

  /**
   * It failed.
   *
   * @param reasonKey why, a message key of the UI
   */
  private fail(reasonKey: string): void {
    this.over = true
    this.abort.abort()
    this.set({ phase: 'failed', compasses: this.current.compasses, reasonKey })
  }

  /**
   * Changes the state and says so.
   *
   * @param state the state
   */
  private set(state: CompassCalState): void {
    this.current = state
    this.tell(state)
  }
}
