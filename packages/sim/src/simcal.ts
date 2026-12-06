// The calibration of the simulated autopilot, as ArduPilot does it (see accelcal.ts in @flight-deck/vehicle for the
// protocol and where it is in the source):
//  - MAV_CMD_PREFLIGHT_CALIBRATION is refused (FAILED, "Disarm to allow calibration") while the vehicle is armed.
//    param1 = 1 calibrates the gyros (ACCEPTED), param5 = 1 starts the full accelerometer calibration, 2 the level, 4
//    the simple one (all ACCEPTED), and a command with param4 only sets the RC calibration flag and is answered
//    UNSUPPORTED, as ArduPilot answers it.
//  - The full calibration asks for the six positions with a COMMAND_LONG of MAV_CMD_ACCELCAL_VEHICLE_POS to everyone,
//    again every `repeatMs` until the position is answered with the same command (acked ACCEPTED; FAILED when it is not
//    the position that is asked for, or `rejectPositions`), which takes the sample, says so in STATUSTEXT and asks for
//    the next. After the sixth it says "Calibration successful" and sends 16777215 (16777216 for a failure) every
//    `repeatMs`, until the next calibration starts.
// Faults for tests: `failAt` (the position at which the calibration fails, 0 for none), `gyroFails` (the gyro
// calibration is answered FAILED: the vehicle was moved), `silent` (the full calibration is accepted and the vehicle
// never asks for a position).
import {
  ArdupilotmegaMavCmd as ApmCmd, CommandAck, CommandLong, MavCmd, MavResult, MavSeverity, StatusText,
  type MavLinkConnection, type Received,
} from '@flight-deck/mavlink'
import { AccelPosition, wholeNumber } from '@flight-deck/vehicle'

/** The calibration commands of the simulated autopilot. */
export class SimCalibration {
  /** How often the vehicle asks for a position again (the real one: every second). */
  repeatMs = 1000
  /** The position at which the calibration fails (0: none). */
  failAt = 0
  /** The gyro calibration is answered FAILED (the vehicle was moved). */
  gyroFails = false
  /** The full calibration is accepted and the vehicle never asks for a position. */
  silent = false
  /** The vehicle does not accept the answers for a position (it acks them FAILED and does not go on). */
  rejectPositions = false
  /**
   * How long a command that calibrates takes (ms): ArduPilot calibrates inside the command and acks after it, so the
   * ack comes that long after the command (SITL: about 500 ms for the gyros, 1000 for the level). A refusal (armed) is
   * acked at once.
   */
  takesMs = 500
  /** How many of the next PREFLIGHT_CALIBRATION commands are carried out and not acked (an ack lost on the link). */
  swallowAcks = 0
  /** How many PREFLIGHT_CALIBRATION commands came (a command sent again is counted again). */
  preflightCommands = 0
  /** How many gyro calibrations ran. */
  gyroRuns = 0
  /** How many full accelerometer calibrations ran. */
  accelRuns = 0
  /** How many level calibrations ran. */
  levelRuns = 0
  /** How many simple accelerometer calibrations ran. */
  simpleRuns = 0
  /** The RC calibration flag (MAV_CMD_PREFLIGHT_CALIBRATION param4). */
  rcCalibrating = false
  /** The positions it was told the vehicle is in, in order. */
  confirmed: number[] = []
  /** The position it waits for now: 1 .. 6, 0 when no full calibration runs. */
  waiting = 0
  /** How the last full calibration ended: 0 not yet, `AccelPosition.SUCCESS` or `AccelPosition.FAILED`. */
  ended = 0
  private timer: ReturnType<typeof setInterval> | undefined = undefined
  private readonly handlers = new Map<number, (m: CommandLong) => void>([
    [MavCmd.PREFLIGHT_CALIBRATION, m => this.preflight(m)],
    [ApmCmd.ACCELCAL_VEHICLE_POS, m => this.position(wholeNumber(m.param1))],
  ])

  /**
   * The calibration of a simulated vehicle.
   *
   * @param conn the vehicle's connection
   * @param armed whether the vehicle is armed
   * @param forMe whether a message to a system and component is for this vehicle
   */
  constructor(
    readonly conn: MavLinkConnection,
    readonly armed: () => boolean,
    readonly forMe: (system: number, component: number) => boolean,
  ) {}

  /** Stops asking (the simulator stops). */
  stop(): void {
    clearInterval(this.timer)
    this.timer = undefined
  }

  /**
   * Handles one message.
   *
   * @param r the message
   * @returns whether it was one of the calibration's
   */
  handle(r: Received): boolean {
    const m = r.message
    if (!(m instanceof CommandLong)) {
      return false
    }
    const handler = this.handlers.get(m.command)
    if (handler === undefined) {
      return false
    }
    if (this.forMe(m.targetSystem, m.targetComponent)) {
      handler(m)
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
   * Sends a COMMAND_ACK.
   *
   * @param command the MAV_CMD
   * @param result the MAV_RESULT
   */
  private ack(command: number, result: number): void {
    const a = new CommandAck()
    a.command = command
    a.result = result
    void this.conn.send(a)
  }

  /**
   * The ack of a command that calibrates: late when `takesMs` says so, never when it is to be swallowed.
   *
   * @param command the MAV_CMD
   * @param result the MAV_RESULT
   */
  private answer(command: number, result: number): void {
    if (this.swallowAcks > 0) {
      this.swallowAcks -= 1
    } else if (this.takesMs > 0) {
      setTimeout(() => this.ack(command, result), this.takesMs)
    } else {
      this.ack(command, result)
    }
  }

  /**
   * Says something in STATUSTEXT (INFO).
   *
   * @param text what
   */
  private say(text: string): void {
    const s = new StatusText()
    s.severity = MavSeverity.INFO
    s.text = text
    void this.conn.send(s)
  }

  /**
   * MAV_CMD_PREFLIGHT_CALIBRATION.
   *
   * @param m the command
   */
  private preflight(m: CommandLong): void {
    const { command } = m
    this.preflightCommands += 1

    if (this.isArmed()) {
      this.say('Disarm to allow calibration')
      this.ack(command, MavResult.FAILED)

      return
    }
    this.rcCalibrating = m.param4 > 0

    if (wholeNumber(m.param1) === 1) {
      this.gyroRuns += 1
      this.answer(command, this.gyroFails ? MavResult.FAILED : MavResult.ACCEPTED)

      return
    }
    this.accelerometer(command, wholeNumber(m.param5))
  }

  /**
   * The calibrations of param5: 1 the full one, 2 the level, 4 the simple one; anything else is UNSUPPORTED.
   *
   * @param command the MAV_CMD
   * @param kind param5
   */
  private accelerometer(command: number, kind: number): void {
    if (kind === 1) {
      this.gyroRuns += 1
      this.accelRuns += 1
      this.answer(command, MavResult.ACCEPTED)
      this.beginFull()
    } else if (kind === 2) {
      this.levelRuns += 1
      this.answer(command, MavResult.ACCEPTED)
    } else if (kind === 4) {
      this.simpleRuns += 1
      this.answer(command, MavResult.ACCEPTED)
    } else {
      this.answer(command, MavResult.UNSUPPORTED)
    }
  }

  /** A full calibration begins: the first position is asked for now and every `repeatMs`. */
  private beginFull(): void {
    clearInterval(this.timer)
    this.confirmed = []
    this.ended = 0
    this.waiting = 1

    if (this.silent) {
      this.waiting = 0

      return
    }
    this.say('Place vehicle level and press any key.')
    this.ask()
    this.timer = setInterval(() => this.ask(), this.repeatMs)
  }

  /** Asks for the position it waits for, or says how it ended. */
  private ask(): void {
    const value = this.waiting > 0 ? this.waiting : this.ended
    if (value === 0) {
      return
    }
    const c = new CommandLong()
    c.command = ApmCmd.ACCELCAL_VEHICLE_POS
    c.param1 = value
    void this.conn.send(c)
  }

  /**
   * Whether the answer for a position is taken: it is the position asked for, and positions are not rejected.
   *
   * @param p the position
   * @returns true when taken
   */
  private takes(p: number): boolean {
    return this.waiting !== 0 && p === this.waiting && !this.rejectPositions
  }

  /**
   * The ground station says the vehicle is in `p`.
   *
   * @param p the position
   */
  private position(p: number): void {
    if (!this.takes(p)) {
      this.ack(ApmCmd.ACCELCAL_VEHICLE_POS, MavResult.FAILED)

      return
    }
    this.ack(ApmCmd.ACCELCAL_VEHICLE_POS, MavResult.ACCEPTED)
    this.confirmed.push(p)
    this.next(p)
    this.ask()
  }

  /**
   * What comes after a position was taken: the failure (`failAt`), the end after the last, or the next position.
   *
   * @param p the position taken
   */
  private next(p: number): void {
    if (p === this.failAt) {
      this.say('Calibration FAILED')
      this.waiting = 0
      this.ended = AccelPosition.FAILED
    } else if (p === AccelPosition.BACK) {
      this.say('Calibration successful')
      this.waiting = 0
      this.ended = AccelPosition.SUCCESS
    } else {
      this.waiting = p + 1
      this.say(`Place vehicle ${AccelPosition.nameOf(this.waiting) ?? ''} and press any key.`)
    }
  }
}
