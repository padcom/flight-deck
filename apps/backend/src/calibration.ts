// The calibrations of the connected vehicle, as the UI asks for them: the full accelerometer calibration (accel.ts), the level
// and the simple one (one command each, the vehicle acks when it is done), the onboard compass calibration (compass.ts), and
// the reboot ArduPilot asks for after it. One calibration at a time, none while the motors are armed (the vehicle refuses
// too, but it is said before anything is sent). Each change of the accelerometer's or the compass's calibration is told to
// the listener (the UI's `cal.accel` and `cal.compass` events). A link that drops or changes ends them: they are for the
// vehicle they were started on.
import type { AccelCalState, CompassCalState, ControlOutcome, LinkState } from '@flight-deck/contract'
import { MavCmd, type MavLinkConnection } from '@flight-deck/mavlink'
import { AccelCalKind, Calibration, CommandCall, type Target, type VehicleState } from '@flight-deck/vehicle'
import { ACCEL_IDLE, ACCEL_SILENCE_MS, AccelRun, accelRunning } from './accel'
import { COMPASS_IDLE, COMPASS_SILENCE_MS, CompassRun, compassRunning } from './compass'
import { DONE, answerOf, outcomeOfResult, refusal } from './outcomes'

/** What the calibrations need of the link. */
export interface CalibrationLink {
  /** The connection to the vehicle and its address, null without one. */
  connection(): { conn: MavLinkConnection, target: Target } | null
  /** What is known of the vehicle. */
  vehicle(): VehicleState
}

/** Who hears the calibrations change. */
export interface CalibrationListener {
  /** The accelerometer calibration changed. */
  accel(state: AccelCalState): void
  /** The compass calibration changed. */
  compass(state: CompassCalState): void
}

/** How long the calibrations wait for the vehicle (tests make them short). */
export interface CalibrationOptions {
  /** How long the vehicle may ask for no position (ms). */
  accelSilenceMs?: number
  /** How long the vehicle may say nothing of the compass calibration (ms). */
  compassSilenceMs?: number
}

/** The kinds of the one-command accelerometer calibrations. */
type OneShot = typeof AccelCalKind.LEVEL | typeof AccelCalKind.SIMPLE

/** The calibrations of the connected vehicle. */
export class Calibrations {
  private accelRun: AccelRun | null = null
  private accelState: AccelCalState = ACCEL_IDLE
  private compassRun: CompassRun | null = null
  private compassState: CompassCalState = COMPASS_IDLE
  /** A level or simple calibration runs. */
  private oneShot = false
  private readonly options: Required<CalibrationOptions>

  /**
   * The calibrations over a link.
   *
   * @param link the link
   * @param listener who hears them change
   * @param options how long they wait
   */
  constructor(
    private readonly link: CalibrationLink,
    private readonly listener: CalibrationListener,
    options: CalibrationOptions = {},
  ) {
    this.options = { accelSilenceMs: ACCEL_SILENCE_MS, compassSilenceMs: COMPASS_SILENCE_MS, ...options }
  }

  /**
   * The accelerometer calibration as it is.
   *
   * @returns its state
   */
  accel(): AccelCalState {
    return this.accelState
  }

  /**
   * The compass calibration as it is.
   *
   * @returns its state
   */
  compass(): CompassCalState {
    return this.compassState
  }

  /**
   * Starts the full accelerometer calibration.
   *
   * @returns how the start went
   */
  startAccel(): Promise<ControlOutcome> {
    const c = this.ready()
    if ('ok' in c) {
      return Promise.resolve(c)
    }
    const run = new AccelRun(c.conn, c.target, s => this.accelChanged(run, s), this.options.accelSilenceMs)
    this.accelRun = run

    return run.start()
  }

  /**
   * Tells the vehicle it is placed as it asked.
   *
   * @returns how it took it
   */
  nextAccel(): Promise<ControlOutcome> {
    return this.accelRun?.next() ?? Promise.resolve(refusal('cal.reason.notAsked'))
  }

  /**
   * Stops following the accelerometer calibration.
   *
   * @returns done
   */
  cancelAccel(): ControlOutcome {
    this.accelRun?.cancel()
    this.accelRun = null
    this.setAccel(ACCEL_IDLE)

    return DONE
  }

  /**
   * The level, or the simple accelerometer calibration: one command, acked when the vehicle is done.
   *
   * @param kind `AccelCalKind.LEVEL` or `AccelCalKind.SIMPLE`
   * @returns how it went
   */
  async oneShotAccel(kind: OneShot): Promise<ControlOutcome> {
    const c = this.ready()
    if ('ok' in c) {
      return c
    }
    this.oneShot = true

    try {
      return outcomeOfResult(await answerOf(() => new Calibration(c.conn, c.target).startAccel(kind)))
    } finally {
      this.oneShot = false
    }
  }

  /**
   * Starts the onboard compass calibration.
   *
   * @returns how the start went
   */
  startCompass(): Promise<ControlOutcome> {
    const c = this.ready()
    if ('ok' in c) {
      return Promise.resolve(c)
    }
    const run = new CompassRun(c, s => this.compassChanged(run, s), this.options.compassSilenceMs)
    this.compassRun = run

    return run.start()
  }

  /**
   * Keeps the compass calibration's result.
   *
   * @returns how the vehicle took it
   */
  async acceptCompass(): Promise<ControlOutcome> {
    const run = this.compassRun
    if (run === null) {
      return refusal('cal.reason.notReported')
    }
    const outcome = await run.accept()
    if (outcome.ok && this.compassRun === run) {
      this.compassRun = null
    }

    return outcome
  }

  /**
   * Stops the compass calibration; the vehicle drops what it did not keep.
   *
   * @returns how the vehicle took the cancel
   */
  cancelCompass(): Promise<ControlOutcome> {
    const run = this.compassRun
    this.compassRun = null
    this.setCompass(COMPASS_IDLE)

    return run === null ? Promise.resolve(DONE) : run.cancel()
  }

  /**
   * Reboots the vehicle (refused while armed, and while a calibration runs).
   *
   * @returns how the vehicle took it
   */
  async reboot(): Promise<ControlOutcome> {
    const c = this.ready()
    if ('ok' in c) {
      return c
    }
    const call = new CommandCall(c.conn, c.target, { timeoutMs: 1000, retries: 0 })
    const outcome = outcomeOfResult(await answerOf(() => call.run(MavCmd.PREFLIGHT_REBOOT_SHUTDOWN, [1])))
    if (outcome.ok) {
      this.setCompass(COMPASS_IDLE)
      this.setAccel(ACCEL_IDLE)
    }

    return outcome
  }

  /**
   * The link changed: a calibration ends with the vehicle it was for (a link that is only lost for a while keeps it).
   *
   * @param state the link
   */
  linkChanged(state: LinkState): void {
    if (state.kind === 'connected' || state.kind === 'lost') {
      return
    }
    this.cancelAccel()
    void this.cancelCompass()
  }

  /**
   * The connection, when a calibration may start: a vehicle, disarmed, and no calibration running.
   *
   * @returns the connection, or why not
   */
  private ready(): { conn: MavLinkConnection, target: Target } | ControlOutcome {
    const c = this.link.connection()
    if (c === null) {
      return refusal('vehicle.notConnected')
    }

    return this.whyNot() ?? c
  }

  /**
   * Why a calibration may not start on a connected vehicle.
   *
   * @returns the refusal, or null when it may
   */
  private whyNot(): ControlOutcome | null {
    if (this.link.vehicle().heartbeat?.armed === true) {
      return refusal('cal.reason.armed')
    }

    return this.busy() ? refusal('cal.reason.busy') : null
  }

  /**
   * Whether a calibration runs.
   *
   * @returns true when one does
   */
  private busy(): boolean {
    return this.oneShot || accelRunning(this.accelState) || compassRunning(this.compassState)
  }

  /**
   * A run's accelerometer calibration changed (one that was replaced or cancelled says nothing more).
   *
   * @param run the run
   * @param state its state
   */
  private accelChanged(run: AccelRun, state: AccelCalState): void {
    if (this.accelRun === run) {
      this.setAccel(state)
    }
  }

  /**
   * A run's compass calibration changed.
   *
   * @param run the run
   * @param state its state
   */
  private compassChanged(run: CompassRun, state: CompassCalState): void {
    if (this.compassRun === run) {
      this.setCompass(state)
    }
  }

  /**
   * Changes the accelerometer calibration's state and says so.
   *
   * @param state the state
   */
  private setAccel(state: AccelCalState): void {
    this.accelState = state
    this.listener.accel(state)
  }

  /**
   * Changes the compass calibration's state and says so.
   *
   * @param state the state
   */
  private setCompass(state: CompassCalState): void {
    this.compassState = state
    this.listener.compass(state)
  }
}
