// The motor test, as a ground station asks for it (ArduPilot: ArduCopter/motor_test.cpp `mavlink_motor_test_start`,
// GCS_MAVLink_Copter.cpp `handle_MAV_CMD_DO_MOTOR_TEST`):
//  - MAV_CMD_DO_MOTOR_TEST spins one motor. param1 is the motor (1 to 12, the TEST sequence: A, B, C ...), param2 the
//    kind of throttle (0: a percent), param3 the throttle, param4 the TIMEOUT in seconds, param5 how many motors in
//    sequence (1: this one), param6 the order.
//  - THE DANGER (read before changing anything here): the vehicle must be landed; it then ARMS ITS MOTORS and DISABLES
//    THE THROTTLE, GCS AND EKF FAILSAFES until the test ends; it takes a timeout of up to 600 seconds, and nothing but
//    the timeout (or a command with a timeout of 0, which ends the test at once) stops the motor. A ground station that
//    dies, loses the link or just forgets leaves a motor spinning, with no failsafe, for as long as it asked.
//  - So this helper never sends a timeout above 2 seconds (`MAX_TEST_SECONDS`) and never a throttle above 20 %
//    (`MAX_TEST_THROTTLE`), whatever it is asked: it throws instead of sending. A test that is to go on is the SAME
//    short test sent again (`hold`: every 800 ms, a test of 1.5 s), so a vehicle that stops hearing from the ground
//    station stops the motor itself within 1.5 s. And every test, however it ends (released, aborted, refused, the ack
//    lost, an error), ends with a stop (timeout 0) that is sent anyway and, when it is not acknowledged, sent again.
//  - A vehicle that is not landed answers FAILED (with its own STATUSTEXT, "Motor Test: ..."): the answer is returned,
//    never hidden. A vehicle that is ARMED does NOT refuse: ArduPilot (SITL, Copter, landed) answers ACCEPTED and spins
//    the motor ("starting motor test"). This helper cannot tell that the vehicle is armed: the CALLER must not call it,
//    and must not call it again, for a vehicle that is armed, or whose armed state is not known.
//  - The number of the motor is the TEST ORDER (A is 1, B is 2 ...), not the output: of a quad X, test 1 spins output
//    3, 2 output 1, 3 output 4 and 4 output 2 (SITL). Which output a test spins is the vehicle's frame; param6 (the
//    order) is ignored by the vehicle.
import { MavCmd, MavLinkError, MavResult, delay, type MavLinkConnection } from '@flight-deck/mavlink'
import { CommandCall, type ParamOptions, type Target } from './operations'

/** The longest test (seconds) this helper sends: the vehicle accepts 600. */
export const MAX_TEST_SECONDS = 2

/** The greatest throttle (percent) this helper sends. */
export const MAX_TEST_THROTTLE = 20

/** The motors a test can name (ArduPilot: AP_MOTORS_MAX_NUM_MOTORS). */
export const MAX_TEST_MOTORS = 12

/** What a held test is made of: a test of this many seconds, sent again every `HOLD_REPEAT_MS`. */
export const HOLD_TEST_SECONDS = 1.5

/** How often a held test is sent again (ms). */
export const HOLD_REPEAT_MS = 800

/** The least repeat time `hold` takes (ms): not too often. */
export const MIN_REPEAT_MS = 100

/** The greatest repeat time `hold` takes (ms): a test of `HOLD_TEST_SECONDS` must still be running when the next is sent. */
export const MAX_REPEAT_MS = 1000

/** How a held test went. */
export interface HoldResult {
  /** How many starts the vehicle accepted. */
  starts: number
  /** The MAV_RESULT of the first start, or -1 when nothing acknowledged it. */
  first: number
  /**
   * Why it ended before it was released, `""` when it was released: `refused` (the vehicle did not accept a start: see
   * `first`), `unacknowledged` (no answer to a start in time: the vehicle may have spun the motor all the same), or the
   * code of another error.
   */
  why: string
  /**
   * Whether the vehicle acknowledged the stop (ACCEPTED). When it did not, the test it was told to run ends by itself
   * within `HOLD_TEST_SECONDS`.
   */
  stopped: boolean
}

/** A held test under way. */
interface Holding {
  /** Sends the starts (aborted by the release). */
  call: CommandCall
  /** The motor. */
  motor: number
  /** The throttle (%). */
  throttlePercent: number
  /** Aborts when the test is released. */
  released: AbortSignal
  /** How often a start is sent (ms). */
  every: number
  /** How many starts the vehicle accepted. */
  starts: number
  /** The MAV_RESULT of the first start, or -1. */
  first: number
  /** Why it ended, `""` while it runs or when released. */
  why: string
  /** 1 when the last start was sent and its answer never came (the release, or no ack in time): its ack may still arrive. */
  unanswered: number
}

/**
 * Whether a value is in a range (NaN is not).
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
 * Checks the length of a test (NaN is outside): an `INVALID_VALUE` MavLinkError when it is not more than 0 and up to
 * `MAX_TEST_SECONDS`.
 *
 * @param seconds the timeout
 */
function checkSeconds(seconds: number): void {
  if (!(seconds > 0 && seconds <= MAX_TEST_SECONDS)) {
    throw new MavLinkError('INVALID_VALUE', `a test of ${seconds} s is not more than 0 and up to ${MAX_TEST_SECONDS} s`)
  }
}

/**
 * Checks that a test is inside the limits: an `INVALID_VALUE` MavLinkError otherwise (NaN is outside).
 *
 * @param motor the motor (1 to 12)
 * @param throttlePercent the throttle (1 to 20 %)
 * @param seconds the timeout (more than 0 and up to 2)
 */
function checkTest(motor: number, throttlePercent: number, seconds: number): void {
  if (!within(motor, 1, MAX_TEST_MOTORS)) {
    throw new MavLinkError('INVALID_VALUE', `motor ${motor} is not 1 to ${MAX_TEST_MOTORS}`)
  }
  if (!within(throttlePercent, 1, MAX_TEST_THROTTLE)) {
    throw new MavLinkError('INVALID_VALUE', `a throttle of ${throttlePercent} % is not 1 to ${MAX_TEST_THROTTLE} %`)
  }
  checkSeconds(seconds)
}

/**
 * Whether an error is the release aborting a start (that is the release, not a failure).
 *
 * @param e the error
 * @param released the release signal
 * @returns true when it is
 */
function isRelease(e: MavLinkError, released: AbortSignal): boolean {
  return e.code === 'ABORTED' && released.aborted
}

/**
 * Why a hold ended on an error.
 *
 * @param e the error
 * @param released the release signal
 * @returns `""` when a start was aborted by the release (that is the release), `unacknowledged` when a start got no
 * answer, else the error's own code (`ERROR` for an error that is not a MavLinkError)
 */
function whyItEnded(e: unknown, released: AbortSignal): string {
  if (!(e instanceof MavLinkError)) {
    return 'ERROR'
  }
  if (isRelease(e, released)) {
    return ''
  }

  return e.code === 'TIMEOUT' ? 'unacknowledged' : e.code
}

/**
 * How many starts may still be acknowledged after a hold ended on an error.
 *
 * @param e the error
 * @returns 1 after a start that was aborted or not answered in time, else 0
 */
function unansweredAfter(e: unknown): number {
  return e instanceof MavLinkError && ['ABORTED', 'TIMEOUT'].includes(e.code) ? 1 : 0
}

/**
 * Waits `ms`, or until `released` is aborted (looking every 20 ms: a release is answered with the stop in that time).
 *
 * @param ms how long
 * @param released the release signal
 */
async function waitUnlessReleased(ms: number, released: AbortSignal): Promise<void> {
  for (let waited = 0; waited < ms && !released.aborted; waited += 20) {
    // eslint-disable-next-line no-await-in-loop -- one look after the other
    await delay(20)
  }
}

/** The motor test of a vehicle. `conn.run()` must be running. */
export class MotorTest {
  /** A start is sent once (never again by itself) and may be aborted with the signal. */
  private readonly startCall: CommandCall
  /** A stop is never aborted, and is sent again if it is not acked. */
  private readonly stopCall: CommandCall
  /** The motor the last test named (a stop names it too: the vehicle checks the number before it looks at the timeout). */
  lastMotor = 1
  private readonly timeoutMs: number

  /**
   * A motor test.
   *
   * @param conn the connection
   * @param target the vehicle
   * @param options how long to wait for an ack (`timeoutMs`, default 1000) and a signal for the starts; `retries` is
   * ignored
   */
  constructor(private readonly conn: MavLinkConnection, private readonly target: Target, options: ParamOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? 1000
    this.startCall = new CommandCall(conn, target, { timeoutMs: this.timeoutMs, retries: 0, signal: options.signal ?? null })
    this.stopCall = new CommandCall(conn, target, { timeoutMs: this.timeoutMs, retries: 2 })
  }

  /**
   * MAV_RESULT of a test of motor `motor` (1 to 12) at `throttlePercent` (1 to 20 %) for `seconds` (more than 0 and up to
   * 2): sent once. A `TIMEOUT` MavLinkError says nothing about what the vehicle did (it may be spinning the motor): send
   * `stop`. Anything outside the limits is an `INVALID_VALUE` MavLinkError and nothing is sent.
   *
   * @param motor the motor (the test order: A is 1)
   * @param throttlePercent the throttle
   * @param seconds how long
   * @returns the MAV_RESULT
   */
  start(motor: number, throttlePercent: number, seconds: number): Promise<number> {
    return this.send(this.startCall, motor, throttlePercent, seconds)
  }

  /**
   * Checks the limits (see `start`), then sends the test once through `call`.
   *
   * @param call what sends it
   * @param motor the motor
   * @param throttlePercent the throttle
   * @param seconds how long
   * @returns the MAV_RESULT
   */
  private async send(call: CommandCall, motor: number, throttlePercent: number, seconds: number): Promise<number> {
    checkTest(motor, throttlePercent, seconds)
    this.lastMotor = motor
    const result = await call.run(MavCmd.DO_MOTOR_TEST, [motor, 0, throttlePercent, seconds, 1, 0])

    return result
  }

  /**
   * MAV_RESULT of the stop: a test of the last motor, at no throttle, with a timeout of 0, which ends the test at once.
   * Sent again (twice) when it is not acknowledged; a `TIMEOUT` MavLinkError when it never is.
   *
   * An ack is matched by its command and its sender only, so an ack that is LATE (of a start whose answer was still
   * awaited) could be taken for the stop's. `unanswered` is how many starts may still be acknowledged: the stop is sent
   * that many times MORE, each one awaited, and the answer is the last one's: what confirms the stop is an ack that came
   * after every late ack of a start could have.
   *
   * A stop sent to a vehicle that has NO test running is not a no-op: ArduPilot takes it for a start (it arms the motors
   * for a moment, turns the throttle, GCS and EKF failsafes off and loads them again) and then stops at once; on a vehicle
   * that is armed it ends by disarming the motors. Send it when a test may be running, which is what `hold` does.
   *
   * @param unanswered how many starts may still be acknowledged
   * @returns the MAV_RESULT
   */
  async stop(unanswered = 0): Promise<number> {
    const params = [this.lastMotor, 0, 0, 0, 1, 0]
    let result = await this.stopCall.run(MavCmd.DO_MOTOR_TEST, params)
    for (let i = 0; i < unanswered; i++) {
      // eslint-disable-next-line no-await-in-loop -- one stop after the other
      result = await this.stopCall.run(MavCmd.DO_MOTOR_TEST, params)
    }

    return result
  }

  /**
   * Spins motor `motor` at `throttlePercent` until `released` is aborted: a test of `HOLD_TEST_SECONDS` sent every
   * `repeatMs`. However it ends (released, a start the vehicle refuses, no answer to a start, an error) the stop is sent,
   * and sent again if it is not acknowledged; a start that was not acknowledged does not keep it from being sent. It does
   * not throw: what happened is in the result.
   *
   * @param motor the motor
   * @param throttlePercent the throttle
   * @param released aborts to end the test
   * @param repeatMs how often the test is sent again (held to `MIN_REPEAT_MS` .. `MAX_REPEAT_MS`: a test must still be
   * running when the next one is sent)
   * @returns how it went
   */
  async hold(motor: number, throttlePercent: number, released: AbortSignal, repeatMs = HOLD_REPEAT_MS): Promise<HoldResult> {
    // The starts of this hold are aborted by the release (a release does not wait for an ack); the stop is not.
    const call = new CommandCall(this.conn, this.target, { timeoutMs: this.timeoutMs, retries: 0, signal: released })
    const every = Math.min(Math.max(repeatMs, MIN_REPEAT_MS), MAX_REPEAT_MS)
    const h: Holding = { call, motor, throttlePercent, released, every, starts: 0, first: -1, why: '', unanswered: 0 }
    try {
      await this.spin(h)
    } catch (error) {
      h.why = whyItEnded(error, released)
      h.unanswered = unansweredAfter(error)
    }
    const stopped = await this.stopQuietly(h.unanswered)

    return { starts: h.starts, first: h.first, why: h.why, stopped }
  }

  /**
   * Sends the starts of a held test until it is released or refused.
   *
   * @param h the test
   */
  private async spin(h: Holding): Promise<void> {
    while (!h.released.aborted && h.why === '') {
      // eslint-disable-next-line no-await-in-loop -- one start after the other
      await this.startOnce(h)
    }
  }

  /**
   * One start of a held test, and the wait before the next.
   *
   * @param h the test
   */
  private async startOnce(h: Holding): Promise<void> {
    const result = await this.send(h.call, h.motor, h.throttlePercent, HOLD_TEST_SECONDS)
    if (h.first < 0) {
      h.first = result
    }
    if (result === MavResult.ACCEPTED) {
      h.starts += 1
      await waitUnlessReleased(h.every, h.released)
    } else {
      h.why = 'refused'
    }
  }

  /**
   * Sends the stop and says whether the vehicle acknowledged it.
   *
   * @param unanswered how many starts may still be acknowledged
   * @returns true when it was ACCEPTED
   */
  private async stopQuietly(unanswered: number): Promise<boolean> {
    try {
      return (await this.stop(unanswered)) === MavResult.ACCEPTED
    } catch {
      return false
    }
  }
}
