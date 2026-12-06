// The motor test of the simulated autopilot, as ArduPilot does it (see motortest.ts in @flight-deck/vehicle for the
// protocol and its danger):
//  - MAV_CMD_DO_MOTOR_TEST (param1 the motor 1 to 12, param2 the throttle type, param3 the throttle, param4 the timeout
//    in seconds, param5 how many motors) is answered FAILED, with "Motor Test: ..." in STATUSTEXT, for a motor that is
//    not 1 to 12 or when the vehicle is not landed (`landed`), and ACCEPTED otherwise, ARMED OR NOT (as SITL does;
//    `refuseWhileArmed` makes it refuse): the motor spins at the throttle for the timeout (at most 600 s) and then stops
//    BY ITSELF; a command with a timeout of 0 stops it at once (ACCEPTED too). A second test replaces the first.
//  - The outputs of the first four motors are what SERVO_OUTPUT_RAW says (see `outputs`): 1000 µs at rest, and 1000 +
//    10 × the throttle for the motor that spins.
// What a test reads: `starts` and `stops` (commands that began and that ended a test), `maxSeconds` (the longest timeout
// it was ever asked for: a test of the helper checks that it is never above 2), `maxThrottle`, `lastMotor`,
// `running()`. Faults for tests: `refuse` (every test is answered FAILED), `swallowAcks` (the next commands are carried
// out and not acknowledged: an ack lost on the link).
import {
  CommandAck, CommandLong, MavCmd, MavResult, MavSeverity, StatusText, type MavLinkConnection, type Received,
} from '@flight-deck/mavlink'
import { wholeNumber } from '@flight-deck/vehicle'

/** The longest timeout the vehicle takes (seconds). */
const VEHICLE_MAX_SECONDS = 600

/** The motor test of the simulated autopilot. */
export class SimMotors {
  /** Whether the vehicle is landed (a test is refused when it is not). */
  landed = true
  /** Every test is answered FAILED. */
  refuse = false
  /** A test is answered FAILED while the vehicle is armed (a real Copter accepts it: off by default). */
  refuseWhileArmed = false
  /** How many of the next DO_MOTOR_TEST commands are carried out and not acknowledged. */
  swallowAcks = 0
  /** The ack of the NEXT command is sent this long (ms) after it (a late ack), and then it is 0 again. */
  delayNextAckMs = 0
  /** How many DO_MOTOR_TEST commands came. */
  commands = 0
  /** How many started a test. */
  starts = 0
  /** How many stopped one. */
  stops = 0
  /** The longest timeout (seconds) any test was asked for. */
  maxSeconds = 0
  /** The greatest throttle (percent) any test was asked for. */
  maxThrottle = 0
  /** The motor of the last command (1 based). */
  lastMotor = 0
  private motor = 0
  private throttle = 0
  private endsAt = 0

  /**
   * The motor test of a simulated vehicle.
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

  /**
   * Whether a motor spins now (a test that has run out has stopped by itself).
   *
   * @returns true when one spins
   */
  running(): boolean {
    if (this.motor !== 0 && Date.now() >= this.endsAt) {
      this.motor = 0
    }

    return this.motor !== 0
  }

  /**
   * The pulse (µs) of each of the 8 outputs of the main port: the first four are the motors.
   *
   * @returns the pulses
   */
  outputs(): number[] {
    const out = [1000, 1000, 1000, 1000, 0, 0, 0, 0]
    if (this.running() && this.motor <= 4) {
      out[this.motor - 1] = 1000 + Math.round(this.throttle * 10)
    }

    return out
  }

  /**
   * Handles one message.
   *
   * @param r the message
   * @returns whether it was a motor test
   */
  handle(r: Received): boolean {
    const m = r.message
    if (!(m instanceof CommandLong) || m.command !== MavCmd.DO_MOTOR_TEST) {
      return false
    }
    if (this.forMe(m.targetSystem, m.targetComponent)) {
      this.test(m)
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
   * Says something in STATUSTEXT (CRITICAL).
   *
   * @param text what
   */
  private say(text: string): void {
    const s = new StatusText()
    s.severity = MavSeverity.CRITICAL
    s.text = text
    void this.conn.send(s)
  }

  /**
   * The ack of a command: lost (`swallowAcks`), late (`delayNextAckMs`: of this command only) or at once.
   *
   * @param result the MAV_RESULT
   */
  private answer(result: number): void {
    if (this.swallowAcks > 0) {
      this.swallowAcks -= 1

      return
    }
    if (this.delayNextAckMs > 0) {
      const wait = this.delayNextAckMs
      this.delayNextAckMs = 0
      setTimeout(() => this.ack(result), wait)

      return
    }
    this.ack(result)
  }

  /**
   * Sends the COMMAND_ACK of DO_MOTOR_TEST.
   *
   * @param result the MAV_RESULT
   */
  private ack(result: number): void {
    const a = new CommandAck()
    a.command = MavCmd.DO_MOTOR_TEST
    a.result = result
    void this.conn.send(a)
  }

  /**
   * Why a test is refused because of the vehicle's state, or "" when it is not. ArduPilot (SITL, Copter) does NOT
   * refuse a motor test while the vehicle is armed and landed: it accepts it. So the simulator accepts it too, unless a
   * test asks it to refuse (`refuseWhileArmed`): the refusal of an armed vehicle is the ground station's to make.
   *
   * @returns the text, or ""
   */
  private stateRefusal(): string {
    if (this.refuseWhileArmed && this.isArmed()) {
      return 'Motor Test: vehicle armed'
    }

    return this.landed ? '' : 'Motor Test: vehicle not landed'
  }

  /**
   * Why a test is refused, or "" when it is not.
   *
   * @param motorNumber the motor asked for
   * @returns the text, or ""
   */
  private refusal(motorNumber: number): string {
    if (this.refuse) {
      return 'Motor Test: refused'
    }
    if (motorNumber < 1 || motorNumber > 12) {
      return 'Motor Test: invalid motor'
    }

    return this.stateRefusal()
  }

  /**
   * Notes what a command asked for: its motor, the longest timeout and the greatest throttle.
   *
   * @param motorNumber the motor
   * @param seconds the timeout
   * @param percent the throttle
   */
  private note(motorNumber: number, seconds: number, percent: number): void {
    this.commands += 1
    this.lastMotor = motorNumber
    // (not Math.max: a NaN changes nothing)
    this.maxSeconds = seconds > this.maxSeconds ? seconds : this.maxSeconds
    this.maxThrottle = percent > this.maxThrottle ? percent : this.maxThrottle
  }

  /**
   * DO_MOTOR_TEST: refused, a stop (timeout 0) or a test that spins a motor.
   *
   * @param m the command
   */
  private test(m: CommandLong): void {
    const motorNumber = wholeNumber(m.param1)
    const seconds = m.param4
    const percent = m.param3
    this.note(motorNumber, seconds, percent)
    const why = this.refusal(motorNumber)
    if (why !== '') {
      this.say(why)
      this.answer(MavResult.FAILED)

      return
    }
    if (seconds <= 0) {
      this.stops += 1
      this.motor = 0
      this.answer(MavResult.ACCEPTED)

      return
    }
    this.starts += 1
    this.motor = motorNumber
    this.throttle = percent
    this.endsAt = Date.now() + Math.round(Math.min(seconds, VEHICLE_MAX_SECONDS) * 1000)
    this.answer(MavResult.ACCEPTED)
  }
}
