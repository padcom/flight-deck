// Calibration of the sensors a vehicle has, as a ground station asks for it (ArduPilot:
// libraries/AP_AccelCal/AP_AccelCal.cpp, libraries/GCS_MAVLink/GCS_Common.cpp `_handle_command_preflight_calibration`,
// `send_accelcal_vehicle_position`):
//  - MAV_CMD_PREFLIGHT_CALIBRATION starts it. param1 = 1: gyroscopes (the vehicle must be still); param5 = 1:
//    accelerometers, all six positions (it calibrates the gyros first); 2: the level (trim) of the vehicle; 4: the
//    simple, one-position accelerometer calibration; 76: accept the calibration the vehicle has as valid. param4 > 0
//    tells the vehicle the RC calibration has begun, 0 that it ended. A vehicle that is armed answers FAILED ("Disarm
//    to allow calibration").
//  - The vehicle calibrates INSIDE the command (the gyro: seconds, with the vehicle still) and acks after it, so the
//    command is sent ONCE and its ack waited for (30 s by default, `ackMs`): a command sent again restarts the
//    calibration, or is answered TEMPORARILY_REJECTED. A timeout is a `TIMEOUT` MavLinkError, and says nothing about
//    what the vehicle did. (SITL, speedup 1: the gyro command is acked about 0.5 s after it is sent, the level about 1
//    s). A vehicle that has just booted does not answer it at all, and then goes silent (no heartbeat either) until it
//    is restarted: in the first seconds after the link is made (SITL boots when it is connected) the vehicle is still
//    calibrating itself. Calibrate only a vehicle that is up (SITL: "AHRS: EKF3 active" in STATUSTEXT, about 3.5 s
//    after the link; the level calibration is answered TEMPORARILY_REJECTED before that).
//  - The full accelerometer calibration is the vehicle asking the ground station, by a COMMAND_LONG of its own
//    (MAV_CMD_ACCELCAL_VEHICLE_POS, 42429, addressed to everyone) which way to place it: param1 is 1 level, 2 left
//    side, 3 right side, 4 nose down, 5 nose up, 6 on its back, and, when it is over, 16777215 (success) or 16777216
//    (failed). It asks again every second until it is answered. The answer is the same command with the same position
//    in param1, sent when the vehicle is in that position; the vehicle acks it (ACCEPTED, or FAILED when it was not
//    waiting for that position). It then takes the sample, and asks for the next position. The vehicle says in
//    STATUSTEXT what it does ("Place vehicle level and press any key.", "Calibration successful", "Calibration
//    FAILED").
//  - Nothing in the protocol cancels a calibration: the vehicle ends it by itself (a position that does not come, a
//    movement while it samples), by the result, or by a reboot.
//  - The RC calibration flag (param4) is the vehicle's: while it is set the vehicle records the extremes of the RC
//    channels. It is set for the time of the calibration, and `rcCalibration` clears it however that ends.
import {
  ArdupilotmegaMavCmd as ApmCmd, CommandLong, MavCmd, MavLinkError, MavResult, type MavLinkConnection, type Received,
} from '@flight-deck/mavlink'
import { CommandCall, type ParamOptions, type Target, from } from './operations'

/** How an accelerometer calibration is asked for (the value of param5). */
export const AccelCalKind = {
  /** All six positions, one after the other, the vehicle asking for each. */
  FULL: 1,
  /** The level of the vehicle (the board's trim): one position, the vehicle on level ground. */
  LEVEL: 2,
  /** One position: the accelerometer offsets only. */
  SIMPLE: 4,
  /** Take the calibration the vehicle has as valid (after its parameters were loaded again). */
  ACCEPT: 76,
} as const

/** The names of the positions and of the ends. */
const POSITION_NAMES = new Map<number, string>([
  [1, 'level'],
  [2, 'left'],
  [3, 'right'],
  [4, 'nose down'],
  [5, 'nose up'],
  [6, 'back'],
  [16777215, 'success'],
  [16777216, 'failed'],
])

/** The positions the vehicle asks for, in the order it asks, and the two ends it reports. */
export const AccelPosition = {
  /** Level. */
  LEVEL: 1,
  /** On its left side. */
  LEFT: 2,
  /** On its right side. */
  RIGHT: 3,
  /** Nose down. */
  NOSEDOWN: 4,
  /** Nose up. */
  NOSEUP: 5,
  /** On its back. */
  BACK: 6,
  /** The end: the calibration succeeded. */
  SUCCESS: 16777215,
  /** The end: the calibration failed. */
  FAILED: 16777216,

  /**
   * Whether `value` asks for the vehicle to be placed (and not an end).
   *
   * @param value the value
   * @returns true for a position
   */
  isPlacement(value: number): boolean {
    return value >= 1 && value <= 6
  },

  /**
   * Whether `value` is the end of the calibration.
   *
   * @param value the value
   * @returns true for an end
   */
  isEnd(value: number): boolean {
    return value === 16777215 || value === 16777216
  },

  /**
   * The name of a position or an end.
   *
   * @param value the value
   * @returns "level", "left", "right", "nose down", "nose up", "back" for a position; "success" or "failed" for an end;
   * null for a number that is none
   */
  nameOf(value: number): string | null {
    return POSITION_NAMES.get(value) ?? null
  },
} as const

/**
 * The whole number a parameter of a command from the vehicle holds. A vehicle's float is checked before it is made an
 * integer.
 *
 * @param value the parameter
 * @returns the number, or -1 when it holds none: NaN, an infinity, a fraction, or a number outside 0 .. 2^24 (a float
 * holds whole numbers exactly up to there)
 */
export function wholeNumber(value: number): number {
  // (+ 0: a -0 is 0)
  return Number.isInteger(value) && value >= 0 && value <= 16777216 ? value + 0 : -1
}

/** What a full accelerometer calibration came to. */
export interface AccelCalResult {
  /** Whether the vehicle said it succeeded. */
  ok: boolean
  /**
   * The positions it asked for, in order (one after the other the same is one: the vehicle repeats a request until it is
   * answered).
   */
  positions: number[]
  /**
   * Why it did not succeed (`""` when it did): `refused` (the vehicle did not take the command; `result` has what it said),
   * `failed` (the vehicle said so), `silent` (no request for a position in time), `abandoned` (the caller did not place the
   * vehicle), `notaccepted` (the vehicle did not accept the answers for a position, three in a row).
   */
  reason: string
  /** The MAV_RESULT of the command that started it. */
  result: number
}

/** How many answers in a row a vehicle may not accept before `run` gives up. */
const NOT_ACCEPTED_LIMIT = 3

/** A full calibration under way. */
interface Walk {
  /**
   * Places the vehicle.
   *
   * @param position the position
   * @returns false for a user who gives up
   */
  place: (position: number) => boolean
  /** How long to wait for a request (ms). */
  waitMs: number
  /** The MAV_RESULT of the start. */
  started: number
  /** The positions asked for. */
  positions: number[]
  /** The position answered last (0: none). */
  answered: number
  /** How many answers in a row the vehicle did not accept. */
  notAccepted: number
}

/**
 * Whether a vehicle's answer to a command that sets or clears the RC flag is one that took it: ACCEPTED, or UNSUPPORTED
 * (what ArduPilot answers a command with only the flag).
 *
 * @param result the MAV_RESULT
 * @returns true when it took it
 */
function flagTaken(result: number): boolean {
  return result === MavResult.ACCEPTED || result === MavResult.UNSUPPORTED
}

/**
 * Whether a message is a COMMAND_LONG for MAV_CMD_ACCELCAL_VEHICLE_POS from the vehicle that holds a whole number.
 *
 * @param r the message
 * @param target the vehicle
 * @returns true when it is
 */
function isPrompt(r: Received, target: Target): boolean {
  const m = r.message

  return m instanceof CommandLong && m.command === ApmCmd.ACCELCAL_VEHICLE_POS && from(r, target)
    && wholeNumber(m.param1) >= 0
}

/**
 * The end of a walk.
 *
 * @param w the walk
 * @param reason why (`""`: success)
 * @returns the result
 */
function ended(w: Walk, reason: string): AccelCalResult {
  return { ok: reason === '', positions: w.positions, reason, result: w.started }
}

/**
 * The end a position says, if it is one.
 *
 * @param w the walk
 * @param position what the vehicle asked
 * @returns the result, or null when it is no end
 */
function endOf(w: Walk, position: number): AccelCalResult | null {
  if (!AccelPosition.isEnd(position)) {
    return null
  }

  return ended(w, position === AccelPosition.SUCCESS ? '' : 'failed')
}

/**
 * Whether a request is one to answer. The vehicle asks again every second until it has the answer: a request for the
 * position just answered is that.
 *
 * @param w the walk
 * @param position what the vehicle asked
 * @returns true to answer it
 */
function isNew(w: Walk, position: number): boolean {
  return AccelPosition.isPlacement(position) && position !== w.answered
}

/**
 * Counts an answer the vehicle did not accept.
 *
 * @param w the walk
 * @returns the end when there were too many in a row, else null
 */
function notAcceptedOnce(w: Walk): AccelCalResult | null {
  w.notAccepted += 1

  return w.notAccepted >= NOT_ACCEPTED_LIMIT ? ended(w, 'notaccepted') : null
}

/**
 * Takes the vehicle's answer to a position.
 *
 * @param w the walk
 * @param p the position
 * @param ok whether the vehicle accepted it
 * @returns the end, or null to go on
 */
function answered(w: Walk, p: number, ok: boolean): AccelCalResult | null {
  if (!ok) {
    return notAcceptedOnce(w)
  }
  w.answered = p
  w.notAccepted = 0

  return null
}

/**
 * Throws an `ABORTED` MavLinkError when the wait ended by an abort (an abort is not a silence).
 *
 * @param signal the signal
 * @returns null (a silence)
 */
function silence(signal: AbortSignal | null): null {
  if (signal?.aborted) {
    throw new MavLinkError('ABORTED', 'the accelerometer calibration was cancelled')
  }

  return null
}

/** What went wrong in the RC calibration, kept until the flag is cleared. */
type Failure = { error: unknown } | null

/**
 * The calibrations the vehicle is asked for with MAV_CMD_PREFLIGHT_CALIBRATION, and the accelerometer calibration that
 * goes on from there. `conn.run()` must be running.
 */
export class Calibration {
  /** For the commands that are answered at once: sent once. */
  private readonly quick: CommandCall
  /** For the commands that calibrate: sent once, and waited for for `ackMs`. */
  private readonly slow: CommandCall
  private readonly signal: AbortSignal | null
  /** Whether the last `rcCalibration` could not clear the vehicle's RC calibration flag (it may still be set). */
  rcFlagStuck = false

  /**
   * A calibration.
   *
   * @param conn the connection
   * @param target the vehicle
   * @param options how long a quick command waits for its ack (`timeoutMs`, default 1000) and a signal; `retries` is
   * ignored: always 0
   * @param ackMs how long a command that calibrates waits for its ack (ms)
   */
  constructor(
    private readonly conn: MavLinkConnection,
    private readonly target: Target,
    private readonly options: ParamOptions = {},
    readonly ackMs = 30_000,
  ) {
    const { timeoutMs, signal } = { timeoutMs: 1000, signal: null, ...options }
    this.signal = signal
    this.quick = new CommandCall(conn, target, { timeoutMs, retries: 0, signal })
    this.slow = new CommandCall(conn, target, { timeoutMs: ackMs, retries: 0, signal: this.signal })
  }

  /**
   * MAV_RESULT of MAV_CMD_PREFLIGHT_CALIBRATION with `params` (p1 .. p5; the rest are zero), sent once and waited for for
   * `ackMs`.
   *
   * @param params the parameters
   * @returns the MAV_RESULT
   */
  preflight(params: number[]): Promise<number> {
    return this.slow.run(MavCmd.PREFLIGHT_CALIBRATION, params)
  }

  /**
   * Calibrates the gyroscopes (the vehicle must be still).
   *
   * @returns ACCEPTED when it has, FAILED when it was moved or is armed
   */
  gyro(): Promise<number> {
    return this.preflight([1, 0, 0, 0, 0])
  }

  /**
   * Starts an accelerometer calibration of `kind` (`AccelCalKind`); for the full one the vehicle goes on by asking for the
   * positions (see `prompt`).
   *
   * @param kind the kind
   * @returns the MAV_RESULT
   */
  startAccel(kind: number): Promise<number> {
    return this.preflight([0, 0, 0, 0, kind])
  }

  /**
   * Tells the vehicle the RC calibration begins (`true`) or ends; the vehicle that has nothing else to do with the command
   * answers UNSUPPORTED (ArduPilot does), though it noted the flag: the answer is not a failure. Use `rcCalibration` to be
   * sure it ends.
   *
   * @param on true when it begins
   * @returns the MAV_RESULT
   */
  rcCalibrating(on: boolean): Promise<number> {
    return this.quick.run(MavCmd.PREFLIGHT_CALIBRATION, [0, 0, 0, on ? 1 : 0, 0])
  }

  /**
   * The RC calibration: the flag is set, `work` runs, and the flag is cleared however that ends: `work` returns, it
   * throws, it is aborted (its signal), or the set was not answered (the vehicle may have set it). A vehicle answers the
   * set ACCEPTED or UNSUPPORTED (ArduPilot answers UNSUPPORTED to a command with only the flag, though it noted it); any
   * other answer is a refusal (FAILED while armed: ArduPilot refuses before it sets the flag), thrown as `REFUSED`, and
   * `work` does not run. The clear is sent without the abort signal, and again once when it is not answered or refused;
   * if that fails too, `rcFlagStuck` is set. What went wrong in the set or in `work` is thrown after the clear; a clear
   * that failed is thrown when nothing else went wrong.
   *
   * @param work what runs while the flag is set
   */
  async rcCalibration(work: () => Promise<void>): Promise<void> {
    this.rcFlagStuck = false
    const failure = await this.withFlag(work)
    const cleared = await this.clearRcFlag()
    if (failure !== null) {
      throw failure.error
    }
    if (cleared !== '') {
      throw new MavLinkError(cleared, 'the vehicle did not end the RC calibration: its flag may still be set')
    }
  }

  /**
   * Sets the RC flag and runs `work`.
   *
   * @param work what runs while the flag is set
   * @returns what went wrong, or null
   */
  private async withFlag(work: () => Promise<void>): Promise<Failure> {
    try {
      const set = await this.rcCalibrating(true)
      if (!flagTaken(set)) {
        throw new MavLinkError('REFUSED', `the vehicle refused the RC calibration (MAV_RESULT ${set})`)
      }
      await work()

      return null
    } catch (error) {
      return { error }
    }
  }

  /**
   * One clear of the RC flag.
   *
   * @param calls what sends it
   * @returns "" when the vehicle took it, else `TIMEOUT` (no answer, or another error) or `REFUSED`
   */
  private async clearOnce(calls: CommandCall): Promise<string> {
    try {
      return flagTaken(await calls.run(MavCmd.PREFLIGHT_CALIBRATION, [0, 0, 0, 0, 0])) ? '' : 'REFUSED'
    } catch {
      return 'TIMEOUT'
    }
  }

  /**
   * Clears the RC flag, with one more try.
   *
   * @returns "" when the vehicle took it (ACCEPTED or UNSUPPORTED), else `TIMEOUT` (no answer) or `REFUSED` (any other
   * answer: FAILED while armed)
   */
  private async clearRcFlag(): Promise<string> {
    const calls = new CommandCall(this.conn, this.target, { timeoutMs: this.options.timeoutMs ?? 1000, retries: 0 })
    let why = 'TIMEOUT'
    for (let attempt = 0; attempt < 2 && why !== ''; attempt++) {
      // eslint-disable-next-line no-await-in-loop -- one try after the other
      why = await this.clearOnce(calls)
    }
    this.rcFlagStuck = why !== ''

    return why
  }

  /**
   * The next position the vehicle asks for. A request that holds no whole number in range (NaN, 1e30) is not one. An
   * `ABORTED` MavLinkError when the signal aborts.
   *
   * @param timeoutMs how long to wait
   * @returns the position (`AccelPosition`), or null when it asked for none in `timeoutMs`
   */
  async prompt(timeoutMs: number): Promise<number | null> {
    const r = await this.conn.waitFor(x => isPrompt(x, this.target), timeoutMs, this.signal)
    if (r === null) {
      return silence(this.signal)
    }

    return r.message instanceof CommandLong ? wholeNumber(r.message.param1) : null
  }

  /**
   * Tells the vehicle it is in `position`, once.
   *
   * @param position the position
   * @returns the MAV_RESULT (FAILED when the vehicle was not asking for it)
   */
  confirm(position: number): Promise<number> {
    return this.quick.run(ApmCmd.ACCELCAL_VEHICLE_POS, [position])
  }

  /**
   * Whether the vehicle accepted `position`.
   *
   * @param position the position
   * @returns false for any other answer, and for none
   */
  private async accepted(position: number): Promise<boolean> {
    try {
      return (await this.confirm(position)) === MavResult.ACCEPTED
    } catch (error) {
      if (error instanceof MavLinkError && error.code === 'TIMEOUT') {
        return false
      }
      throw error
    }
  }

  /**
   * The whole full calibration: starts it, and for each position the vehicle asks for calls `place` (which returns once
   * the vehicle is in that position, `false` for a user who gives up; a caller that has to wait for a person drives
   * `prompt` and `confirm` itself), then answers the vehicle. A position is answered once, and taken as answered when the
   * vehicle accepts it; a vehicle that does not accept the answers (three in a row) ends it with `notaccepted`. Ends with
   * the vehicle's result.
   *
   * @param place places the vehicle
   * @param waitMs how long to wait for a request (the vehicle asks every second, and gives up itself after a minute or so
   * with nothing)
   * @returns how it went
   */
  async run(place: (position: number) => boolean, waitMs = 30_000): Promise<AccelCalResult> {
    const started = await this.startAccel(AccelCalKind.FULL)
    const w: Walk = { place, waitMs, started, positions: [], answered: 0, notAccepted: 0 }
    let result = started === MavResult.ACCEPTED ? null : ended(w, 'refused')
    while (result === null) {
      // eslint-disable-next-line no-await-in-loop -- one request after the other
      result = await this.step(w)
    }

    return result
  }

  /**
   * One request of the vehicle, answered.
   *
   * @param w the walk
   * @returns the end, or null to go on
   */
  private async step(w: Walk): Promise<AccelCalResult | null> {
    const position = await this.prompt(w.waitMs)
    if (position === null) {
      return ended(w, 'silent')
    }
    const end = endOf(w, position)
    if (end !== null) {
      return end
    }

    return isNew(w, position) ? this.answer(w, position) : null
  }

  /**
   * Places the vehicle in `p` and answers the vehicle.
   *
   * @param w the walk
   * @param p the position
   * @returns the end, or null to go on
   */
  private async answer(w: Walk, p: number): Promise<AccelCalResult | null> {
    if (w.positions.at(-1) !== p) {
      w.positions.push(p)
    }
    if (!w.place(p)) {
      return ended(w, 'abandoned')
    }
    const ok = await this.accepted(p)

    return answered(w, p, ok)
  }
}
