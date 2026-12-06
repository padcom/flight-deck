// The motor test (Mission Planner's Motor Test): one motor, for at most two seconds and at no more than a fifth of its throttle
// (packages/vehicle's motortest.ts, which says why). The vehicle ends a test by itself when its time is over. None starts while
// the vehicle is armed or its state is not known, nor while another runs. A start that was not answered is stopped at once, as
// the motor may be turning; a stop is sent only while a test may run (without one, the vehicle takes it for a start).
import type { ControlOutcome } from '@flight-deck/contract'
import { MavResult } from '@flight-deck/mavlink'
import { MAX_TEST_MOTORS, MAX_TEST_SECONDS, MAX_TEST_THROTTLE, MotorTest } from '@flight-deck/vehicle'
import type { CalibrationLink } from './calibration'
import { DONE, answerOf, outcomeOfResult, refusal } from './outcomes'

/** A test asked for. */
export interface MotorSpin {
  /** The motor, in the test's order (A is 1). */
  motor: number
  /** The throttle (%). */
  throttle: number
  /** How long (s). */
  seconds: number
}

/**
 * Whether a value is in a range.
 *
 * @param value the value
 * @param least the least
 * @param most the most
 * @returns true when it is
 */
function within(value: number, least: number, most: number): boolean {
  return value >= least && value <= most
}

/**
 * Whether a test is within the limits. It is checked before anything is sent: a stop sent for a test that never started would
 * arm the vehicle for a moment.
 *
 * @param spin the test
 * @param spin.motor the motor
 * @param spin.throttle the throttle
 * @param spin.seconds how long
 * @returns true when it is
 */
function allowed({ motor, throttle, seconds }: MotorSpin): boolean {
  const named = Number.isInteger(motor) && within(motor, 1, MAX_TEST_MOTORS)

  return named && within(throttle, 1, MAX_TEST_THROTTLE) && within(seconds, 0.1, MAX_TEST_SECONDS)
}

/** The motor tests of the connected vehicle. */
export class Motors {
  /** The test that may be running, and when it is over. */
  private last: { test: MotorTest, until: number } | null = null

  /**
   * The motor tests over a link.
   *
   * @param link the link
   */
  constructor(private readonly link: CalibrationLink) {}

  /**
   * Spins a motor.
   *
   * @param spin the test
   * @returns how the vehicle took it
   */
  test(spin: MotorSpin): Promise<ControlOutcome> {
    const refused = allowed(spin) ? this.refused() : refusal('motors.reason.limits')
    if (refused !== null) {
      return Promise.resolve(refused)
    }
    const c = this.link.connection()

    return c === null ? Promise.resolve(refusal('vehicle.notConnected')) : this.spin(spin, new MotorTest(c.conn, c.target))
  }

  /**
   * Sends a test.
   *
   * @param spin the test
   * @param test what sends it
   * @returns how the vehicle took it
   */
  private async spin(spin: MotorSpin, test: MotorTest): Promise<ControlOutcome> {
    this.last = { test, until: Date.now() + spin.seconds * 1000 + 1000 }
    const result = await answerOf(() => test.start(spin.motor, spin.throttle, spin.seconds))

    return this.after(result)
  }

  /**
   * Stops the test that runs.
   *
   * @returns how the vehicle took it
   */
  async stop(): Promise<ControlOutcome> {
    const { last } = this
    if (last === null || Date.now() > last.until) {
      return DONE
    }

    return outcomeOfResult(await answerOf(() => last.test.stop()))
  }

  /**
   * What is to be done after a start was answered, or was not.
   *
   * @param result the answer, or null
   * @returns how the test went
   */
  private async after(result: number | null): Promise<ControlOutcome> {
    if (result === null) {
      await this.stop()
    }

    if (result !== MavResult.ACCEPTED) {
      this.last = null
    }

    return outcomeOfResult(result)
  }

  /**
   * Whether a test may be running.
   *
   * @returns true when one may
   */
  private running(): boolean {
    return this.last !== null && Date.now() <= this.last.until
  }

  /**
   * Why no test can start.
   *
   * @returns the refusal, or null when one can
   */
  private refused(): ControlOutcome | null {
    const { heartbeat } = this.link.vehicle()
    if (heartbeat === null) {
      return refusal('vehicle.notConnected')
    }
    if (this.running()) {
      return refusal('motors.reason.busy')
    }

    return heartbeat.armed ? refusal('motors.reason.armed') : null
  }
}
