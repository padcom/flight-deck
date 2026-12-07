// Arming, flight modes and pause/continue, as a ground station asks for them (ArduPilot: GCS_MAVLink_Copter.cpp
// `handle_command_component_arm_disarm`, `handle_command_do_set_mode`, `handle_command_pause_continue`,
// `handle_command_run_prearm_check`):
//  - MAV_CMD_COMPONENT_ARM_DISARM: param1 1 arms, 0 disarms. param2 is a MAGIC NUMBER: 2989 arms WITHOUT the pre-arm
//    checks, 21196 disarms a vehicle that is FLYING (its motors stop where it is). ArduPilot (GCS_Common.cpp, 4.7.2)
//    skips the pre-arm checks of an ARM for EITHER number, so 21196 on an arm is a forced arm too. Both are the most
//    dangerous things this file can send, so:
//      * `arm()` and `disarm()` always send param2 0: the vehicle runs its pre-arm checks and refuses to disarm in the
//        air;
//      * 21196 is sent by `emergencyStop()` ONLY (and nothing sends it without the caller having asked for exactly
//        that);
//      * 2989 is sent by NOTHING: there is no forced arm here. (`MAGIC_SKIP_CHECKS` is kept for the simulator.)
//    The paramater lists are built by pure functions (`armParams`, `emergencyStopParams` ...), so that a test can look
//    at every one.
//  - MAV_CMD_DO_SET_MODE: param1 1 (the custom mode is used), param2 the mode (ArduCopter: 0 STABILIZE, 2 ALT_HOLD, 3
//    AUTO, 4 GUIDED, 5 LOITER, 6 RTL, 9 LAND ...).
//  - MAV_CMD_DO_PAUSE_CONTINUE: param1 0 pauses the mission (or a guided move), 1 continues it.
//  - MAV_CMD_RUN_PREARM_CHECKS: runs the pre-arm checks (the vehicle says what fails in STATUSTEXT "PreArm: ...").
//  - MAV_CMD_NAV_TAKEOFF (ArduCopter GCS_MAVLink_Copter.cpp `handle_MAV_CMD_NAV_TAKEOFF`, takeoff.cpp
//    `do_user_takeoff_U_m`): param7 is the altitude in metres ABOVE HOME (a COMMAND_LONG is taken as the relative
//    frame), param3 0 means horizontal navigation is required (the vehicle needs a position), params 4 to 6 are not
//    used. The vehicle answers FAILED unless it is ARMED, still on the ground and in a mode that takes off by itself
//    when a position is required (`has_user_takeoff(true)`: GUIDED and the guided ones that inherit it (AVOID_ADSB,
//    GUIDED_NOGPS, FOLLOW), LOITER, POSHOLD and ZIGZAG; ALT_HOLD, SPORT and the like only take off without it, which
//    param3 0 does not ask for), and when the altitude is not above where it is; ACCEPTED starts the climb. It is the
//    motion that begins a flight, so it is sent ONCE like the rest (a takeoff whose ack was lost may be under way).
//    THIS LIBRARY does not choose the mode: the caller's own rule may be stricter (the Drone Configurator's Take off
//    puts the vehicle in GUIDED first).
//  - MAV_CMD_DO_REPOSITION (ArduCopter GCS_MAVLink_Copter.cpp:431 `handle_command_int_do_reposition`, a COMMAND_INT: x
//    and y are the latitude and longitude in degrees times 1e7, z the altitude in the frame): DENIED unless the vehicle
//    is in a guided mode, or param2 has the change-mode bit (1: the vehicle changes to GUIDED itself; THIS LIBRARY
//    NEVER SETS IT: the caller puts the vehicle in GUIDED first, as for a takeoff, so a reposition cannot change the
//    mode behind the caller's back); DENIED for a latitude or longitude that is not on the globe, a frame it does not
//    know, or an altitude that is NaN or beyond the integer storage (GCS_Common.cpp:5222 `location_from_command_t`);
//    FAILED when the guided mode cannot take the destination. param1 (speed) is NOT used by a Copter: the speed is
//    `setSpeed` (DO_CHANGE_SPEED), a separate command, so that a reposition never changes a speed by itself. The frame
//    is GLOBAL_RELATIVE_ALT_INT: the altitude is metres above HOME. ACCEPTED means the destination was loaded, not that
//    the vehicle has arrived (it flies there, and stays: its position says what it does). The vehicle DENIES a place
//    whose latitude and longitude are both 0 ("use the current point") and an altitude of 0 in a frame that is relative
//    to home ("use the current altitude"): ArduCopter GCS_MAVLink_Copter.cpp:444
//    `request_location.sanitize(copter.current_loc)` returns true when it had to change the place, and the handler
//    answers DENIED (libraries/AP_Common/Location.cpp:541 and :548). So `reposition` REFUSES both before anything is
//    sent (an altitude must be above 0), and the simulator DENIES them as the vehicle does.
//  - MAV_CMD_DO_CHANGE_SPEED (GCS_MAVLink_Copter.cpp:633): param1 the speed type (1 ground speed), param2 the speed
//    (m/s, DENIED unless above 0), param3 throttle (-1: no change).
//  - MAV_CMD_DO_SET_HOME (GCS_Common.cpp:5491 `handle_command_do_set_home`): param1 1 uses the vehicle's CURRENT
//    location; 0 with a latitude and longitude (a COMMAND_INT, frame global, altitude above sea level) sets that place;
//    any other param1 is FAILED. A latitude and a longitude that are BOTH 0 mean "the current location" too (line
//    5493): `setHome` REFUSES 0, 0 before sending, because a place that falls back to where the vehicle is, in the air
//    as well, is not the place that was asked for. DENIED for a place that is not on the globe; FAILED when the vehicle
//    has no EKF origin yet (ArduCopter commands.cpp:58 `Copter::set_home`). It CHANGES WHERE RTL GOES, so it is the
//    caller's to ask the user first; it is sent once like the rest. It moves the home ALTITUDE as well: home's height
//    above sea level is the reference of every altitude above home (a reposition's, a takeoff's) and the height RTL
//    lands from, so after it the same target altitude is another height; the simulator models this (`homeAmsl`).
//  - A Copter has no DO_CHANGE_ALTITUDE (nothing handles it): a change of altitude is a reposition to where the vehicle
//    is, with another altitude (`changeAltitude`).
//  - RETRIES ARE 0, ON PURPOSE. A command that was not acknowledged may well have been carried out (an arm whose ack
//    was lost has ARMED the vehicle): sending it again, later, could arm a vehicle somebody has since disarmed. So
//    every command is sent ONCE and a missing ack is returned as `acknowledged: false` (the one exception is the
//    emergency stop: `emergencyStopRetrying` sends it up to 3 times, because it is idempotent); what the vehicle is
//    doing is read from its HEARTBEAT, not guessed. An IN_PROGRESS ack is waited past, for the final one, inside the
//    same timeout (nothing is sent again).
//  - AFTER AN ABORT (the signal) the command MAY ALREADY HAVE BEEN SENT: an `ABORTED` error does not say the vehicle
//    did nothing.
import { MavCmd, MavFrame, MavLinkError, MavResult, type MavLinkConnection } from '@flight-deck/mavlink'
import { CommandCall, type CommandPosition, type ParamOptions, type Target } from './operations'

/** The magic number of param2 that disarms a vehicle in flight. Only `emergencyStopParams` uses it. */
export const MAGIC_FORCE_DISARM = 21196

/**
 * The magic number of param2 that arms without the pre-arm checks. NOTHING sends it (it is for the simulator and
 * for tests).
 */
export const MAGIC_SKIP_CHECKS = 2989

/** How long `emergencyStopRetrying` waits for an ack before it sends the stop again (ms). */
export const STOP_GAP_MS = 500

/** How many more times `emergencyStopRetrying` sends the stop. */
export const STOP_RESENDS = 2

/** The greatest custom mode a helper sends (a Copter has fewer than 30). */
export const MAX_MODE = 255

/**
 * The highest takeoff altitude this library puts in a command (m): a number that is not a flight a person means (the
 * caller's own limit, which is far lower, comes first; this only keeps a typo or a unit mistake from going out).
 */
export const MAX_TAKEOFF_M = 1000

/**
 * The parameters of an arm (`arm` true) or a disarm: param2 is 0 (the pre-arm checks run, a flying vehicle refuses to
 * disarm).
 *
 * @param arm true to arm
 * @returns the seven parameters
 */
export function armParams(arm: boolean): number[] {
  return [arm ? 1 : 0, 0, 0, 0, 0, 0, 0]
}

/**
 * The parameters of the emergency stop: a disarm with the magic number that works in flight. The only list that has
 * one.
 *
 * @returns the seven parameters
 */
export function emergencyStopParams(): number[] {
  return [0, MAGIC_FORCE_DISARM, 0, 0, 0, 0, 0]
}

/**
 * The parameters of DO_SET_MODE to the Copter mode `mode`: base mode 1 (custom mode enabled). An `INVALID_VALUE`
 * MavLinkError for a mode that is not 0 to `MAX_MODE`.
 *
 * @param mode the custom mode
 * @returns the seven parameters
 */
export function modeParams(mode: number): number[] {
  if (!(mode >= 0 && mode <= MAX_MODE)) {
    throw new MavLinkError('INVALID_VALUE', `mode ${mode} is not 0 to ${MAX_MODE}`)
  }

  return [1, mode, 0, 0, 0, 0, 0]
}

/**
 * The parameters of DO_PAUSE_CONTINUE: 0 pauses, 1 continues.
 *
 * @param resume true to continue
 * @returns the seven parameters
 */
export function pauseParams(resume: boolean): number[] {
  return [resume ? 1 : 0, 0, 0, 0, 0, 0, 0]
}

/**
 * The parameters of RUN_PREARM_CHECKS: none.
 *
 * @returns the seven parameters
 */
export function prearmParams(): number[] {
  return [0, 0, 0, 0, 0, 0, 0]
}

/**
 * The parameters of NAV_TAKEOFF to `altitude` metres above home: param3 0 (horizontal navigation required), param7
 * the
 * altitude, no position (params 4 to 6 are not used by a Copter). The altitude must be above 0 and at most
 * `MAX_TAKEOFF_M`, and a number (else an `INVALID_VALUE` MavLinkError).
 *
 * @param altitude metres above home
 * @returns the seven parameters
 */
export function takeoffParams(altitude: number): number[] {
  if (!(altitude > 0) || altitude > MAX_TAKEOFF_M) {
    throw new MavLinkError('INVALID_VALUE', `a takeoff altitude is above 0 and at most ${MAX_TAKEOFF_M} m, not ${altitude}`)
  }

  return [0, 0, 0, 0, 0, 0, altitude]
}

/**
 * The altitude (m above home) beyond which a reposition is not sent: a typo or a unit mistake (the caller's own
 * limit comes first).
 */
export const MAX_REPOSITION_M = 1000

/** The speed (m/s) beyond which a change of speed is not sent (the caller's own limit comes first). */
export const MAX_SPEED_MS = 30

/** DO_CHANGE_SPEED's speed types: for the speed over the ground, and through the air. */
const SPEED_TYPES = [1, 0]

/**
 * Whether a latitude and a longitude (degrees times 1e7) are both 0: ArduPilot's "the current point"
 * (Location.cpp:541),
 * not the place at 0, 0.
 *
 * @param x the latitude × 1e7
 * @param y the longitude × 1e7
 * @returns true when both are 0
 */
export function isTheCurrentPoint(x: number, y: number): boolean {
  return x === 0 && y === 0
}

/**
 * A latitude or a longitude in degrees as the whole number of degrees times 1e7 a COMMAND_INT carries; an
 * `INVALID_VALUE` MavLinkError for one that is not a number or beyond `limit`.
 *
 * @param degrees the angle
 * @param limit 90 for a latitude, 180 for a longitude
 * @param what what it is, for the error
 * @returns degrees × 1e7
 */
export function degreesE7(degrees: number, limit: number, what: string): number {
  if (!(degrees >= -limit) || degrees > limit) {
    throw new MavLinkError('INVALID_VALUE', `${what} is -${limit} to ${limit} degrees, not ${degrees}`)
  }

  return Math.round(degrees * 10000000)
}

/**
 * The first four parameters of DO_REPOSITION: speed -1 (a Copter does not use it), flags 0 (NO change of mode: the
 * vehicle must already be in GUIDED), radius 0, yaw 0 (not used).
 *
 * @returns the four parameters
 */
export function repositionParams(): number[] {
  return [-1, 0, 0, 0]
}

/**
 * The parameters of DO_CHANGE_SPEED to `speed` m/s of ground speed, or of air speed (above 0, at most `MAX_SPEED_MS`, else an
 * `INVALID_VALUE` MavLinkError; throttle: no change).
 *
 * @param speed m/s
 * @param air whether it is the speed through the air
 * @returns the seven parameters
 */
export function speedParams(speed: number, air?: boolean): number[] {
  if (!(speed > 0) || speed > MAX_SPEED_MS) {
    throw new MavLinkError('INVALID_VALUE', `a speed is above 0 and at most ${MAX_SPEED_MS} m/s, not ${speed}`)
  }

  return [SPEED_TYPES[Number(air === true)]!, speed, -1, 0, 0, 0, 0]
}

/**
 * The parameters of DO_SET_HOME to where the vehicle is: param1 1.
 *
 * @returns the seven parameters
 */
export function homeHereParams(): number[] {
  return [1, 0, 0, 0, 0, 0, 0]
}

/** What the vehicle said to a command. */
export interface ControlResult {
  /** Whether an ack came at all. When not, `result` is -1 and the command MAY have been carried out. */
  acknowledged: boolean
  /** The MAV_RESULT, or -1 when nothing acknowledged the command. */
  result: number
  /** Whether the vehicle accepted it (ACCEPTED). */
  accepted: boolean
  /**
   * The name of the result: `ACCEPTED`, `TEMPORARILY_REJECTED`, `DENIED`, `UNSUPPORTED`, `FAILED`, `CANCELLED` ...,
   * or `UNACKNOWLEDGED`.
   */
  name: string
}

/**
 * The name of a MAV_RESULT.
 *
 * @param result the MAV_RESULT, or -1
 * @returns its name (`UNACKNOWLEDGED` for -1, the number for one this library does not know)
 */
export function resultName(result: number): string {
  if (result < 0) {
    return 'UNACKNOWLEDGED'
  }

  return MavResult.nameOf(result) ?? `${result}`
}

/**
 * The result of a command the vehicle answered with `result`.
 *
 * @param result the MAV_RESULT
 * @returns the result
 */
export function controlResult(result: number): ControlResult {
  return { acknowledged: true, result, accepted: result === MavResult.ACCEPTED, name: resultName(result) }
}

/**
 * The result of a command nothing acknowledged.
 *
 * @returns the result
 */
export function unacknowledged(): ControlResult {
  return { acknowledged: false, result: -1, accepted: false, name: 'UNACKNOWLEDGED' }
}

/**
 * The result of a command sent once: a `TIMEOUT` (no ack) is the result `UNACKNOWLEDGED`, never an error and never
 * sent
 * again; any other error (the signal aborted it, a value that can't be sent) is thrown, and the command MAY ALREADY
 * HAVE
 * BEEN SENT (and carried out) by then.
 *
 * @param work what sends it
 * @returns the result
 */
async function once(work: () => Promise<number>): Promise<ControlResult> {
  try {
    return controlResult(await work())
  } catch (error) {
    if (error instanceof MavLinkError && error.code === 'TIMEOUT') {
      return unacknowledged()
    }
    throw error
  }
}

/** Arming, modes and pause of a vehicle. `conn.run()` must be running. Every command is sent ONCE. */
export class VehicleControl {
  private readonly call: CommandCall
  private readonly signal: AbortSignal | null

  /**
   * A controller.
   *
   * @param conn the connection
   * @param target the vehicle
   * @param options how long to wait for an ack (`timeoutMs`, default 1000) and a signal; `retries` is ignored:
   * always 0
   */
  constructor(private readonly conn: MavLinkConnection, private readonly target: Target, options: ParamOptions = {}) {
    this.signal = options.signal ?? null
    this.call = new CommandCall(conn, target, { timeoutMs: options.timeoutMs ?? 1000, retries: 0, signal: this.signal })
  }

  /**
   * Arms: the vehicle runs its pre-arm checks and answers FAILED (and says why in STATUSTEXT "PreArm: ...") when one
   * fails.
   *
   * @returns what the vehicle said
   */
  arm(): Promise<ControlResult> {
    return this.send(MavCmd.COMPONENT_ARM_DISARM, () => armParams(true))
  }

  /**
   * Disarms: a vehicle that is flying refuses (FAILED).
   *
   * @returns what the vehicle said
   */
  disarm(): Promise<ControlResult> {
    return this.send(MavCmd.COMPONENT_ARM_DISARM, () => armParams(false))
  }

  /**
   * The emergency stop: disarms WHATEVER the vehicle is doing (it falls). The only command here that can.
   *
   * @returns what the vehicle said
   */
  emergencyStop(): Promise<ControlResult> {
    return this.send(MavCmd.COMPONENT_ARM_DISARM, emergencyStopParams)
  }

  /**
   * The emergency stop, SENT AGAIN until the vehicle answers: at most 3 sends, `gapMs` (default 500) apart. It is
   * the one
   * command that may be repeated: a forced disarm of a vehicle that is already disarmed is accepted and changes
   * nothing,
   * and a stop that is lost on a poor link is the worst loss of all. The same command, the same force value, nothing
   * else. The answer is the first ack's (it can be the ack of an earlier send, or of a normal disarm in flight: an
   * ack is
   * matched by its command number and sender only, so that the vehicle has STOPPED is read from its heartbeat, not
   * from
   * the ack).
   *
   * @param gapMs how long to wait for an ack before sending again
   * @returns what the vehicle said
   */
  emergencyStopRetrying(gapMs = STOP_GAP_MS): Promise<ControlResult> {
    const again = new CommandCall(this.conn, this.target, { timeoutMs: gapMs, retries: STOP_RESENDS, signal: this.signal })

    return once(() => again.run(MavCmd.COMPONENT_ARM_DISARM, emergencyStopParams()))
  }

  /**
   * Changes the flight mode to the Copter mode `mode` (0 to 255; anything else is an `INVALID_VALUE` MavLinkError and
   * nothing is sent).
   *
   * @param mode the custom mode
   * @returns what the vehicle said
   */
  setMode(mode: number): Promise<ControlResult> {
    return this.send(MavCmd.DO_SET_MODE, () => modeParams(mode))
  }

  /**
   * Takes off to `altitude` metres above home (above 0, at most `MAX_TAKEOFF_M`; anything else is an `INVALID_VALUE`
   * MavLinkError and nothing is sent). The vehicle must be armed, on the ground and in a mode that can take off
   * (GUIDED
   * and its inheritors, LOITER, POSHOLD, ZIGZAG), else it answers FAILED. Sent once.
   *
   * @param altitude metres above home
   * @returns what the vehicle said
   */
  takeoff(altitude: number): Promise<ControlResult> {
    return this.send(MavCmd.NAV_TAKEOFF, () => takeoffParams(altitude))
  }

  /**
   * Flies to a place, in GUIDED (the vehicle must already be in it, else it answers DENIED: this never changes the
   * mode):
   * `latitude` and `longitude` in degrees, `altitude` metres above home (a number, above 0 and at most
   * `MAX_REPOSITION_M`). Anything else is an `INVALID_VALUE` MavLinkError and nothing is sent: a latitude and
   * longitude
   * both 0 and an altitude of 0 also, because the vehicle takes them to mean "here" and DENIES the command
   * (Location.cpp:541, :548). Sent once. ACCEPTED means the destination was loaded.
   *
   * @param latitude degrees
   * @param longitude degrees
   * @param altitude metres above home
   * @returns what the vehicle said
   */
  async reposition(latitude: number, longitude: number, altitude: number): Promise<ControlResult> {
    if (!(altitude > 0) || altitude > MAX_REPOSITION_M) {
      throw new MavLinkError(
        'INVALID_VALUE',
        `a reposition altitude is above 0 and at most ${MAX_REPOSITION_M} m above home, not ${altitude}`,
      )
    }
    const x = degreesE7(latitude, 90, 'a latitude')
    const y = degreesE7(longitude, 180, 'a longitude')
    if (isTheCurrentPoint(x, y)) {
      throw new MavLinkError(
        'INVALID_VALUE',
        'a latitude and a longitude of 0 and 0 mean \'where the vehicle is\' to a vehicle, not a place',
      )
    }
    const position = { frame: MavFrame.GLOBAL_RELATIVE_ALT_INT, x, y, z: altitude }
    const result = await this.sendInt(MavCmd.DO_REPOSITION, position, repositionParams())

    return result
  }

  /**
   * Goes to another altitude where the vehicle is: a reposition to `latitude` and `longitude` (the vehicle's own
   * position,
   * as the caller knows it) at `altitude` metres above home. A Copter has no DO_CHANGE_ALTITUDE. THE POSITION MUST BE
   * FRESH: the vehicle flies to the place it is given, so a position from a while ago sends it back to where it was
   * (and
   * drops what it was flying to). The caller checks the age of the position it passes; this library cannot.
   *
   * @param latitude degrees
   * @param longitude degrees
   * @param altitude metres above home
   * @returns what the vehicle said
   */
  changeAltitude(latitude: number, longitude: number, altitude: number): Promise<ControlResult> {
    return this.reposition(latitude, longitude, altitude)
  }

  /**
   * Changes the speed of the guided mode to `speed` m/s (above 0, at most `MAX_SPEED_MS`). Sent once.
   *
   * @param speed m/s
   * @param air whether it is the speed through the air
   * @returns what the vehicle said
   */
  setSpeed(speed: number, air = false): Promise<ControlResult> {
    return this.send(MavCmd.DO_CHANGE_SPEED, () => speedParams(speed, air))
  }

  /**
   * Sets HOME to where the vehicle is, height included: RTL will return here from now on, and what the vehicle's
   * height
   * above home is changes with it (in the air it becomes 0). Sent once; FAILED when the vehicle has no EKF origin
   * yet.
   *
   * @returns what the vehicle said
   */
  setHomeHere(): Promise<ControlResult> {
    return this.send(MavCmd.DO_SET_HOME, homeHereParams)
  }

  /**
   * Sets HOME to a place (a COMMAND_INT, frame global: the altitude is metres above SEA LEVEL, from -10000 to
   * 100000): RTL
   * will return there from now on, and the home altitude moves with it (every altitude above home changes its
   * reference). A latitude and longitude of 0 and 0 are refused (a vehicle takes them for "here": use `setHomeHere`).
   * Sent once.
   *
   * @param latitude degrees
   * @param longitude degrees
   * @param altitude metres above sea level
   * @returns what the vehicle said
   */
  async setHome(latitude: number, longitude: number, altitude: number): Promise<ControlResult> {
    const x = degreesE7(latitude, 90, 'a latitude')
    const y = degreesE7(longitude, 180, 'a longitude')
    if (isTheCurrentPoint(x, y)) {
      throw new MavLinkError(
        'INVALID_VALUE',
        'a latitude and a longitude of 0 and 0 mean \'where the vehicle is\' to a vehicle: use setHomeHere',
      )
    }
    if (!(altitude > -10000) || altitude > 100000) {
      throw new MavLinkError('INVALID_VALUE', `a home altitude is above sea level and not ${altitude}`)
    }
    const result = await this.sendInt(MavCmd.DO_SET_HOME, { frame: MavFrame.GLOBAL, x, y, z: altitude }, [0, 0, 0, 0])

    return result
  }

  /**
   * Pauses the mission (or the guided move).
   *
   * @returns what the vehicle said
   */
  pause(): Promise<ControlResult> {
    return this.send(MavCmd.DO_PAUSE_CONTINUE, () => pauseParams(false))
  }

  /**
   * Continues it.
   *
   * @returns what the vehicle said
   */
  resume(): Promise<ControlResult> {
    return this.send(MavCmd.DO_PAUSE_CONTINUE, () => pauseParams(true))
  }

  /**
   * Asks the vehicle to run its pre-arm checks: FAILED when one fails (the text is in its STATUSTEXT).
   *
   * @returns what the vehicle said
   */
  runPrearmChecks(): Promise<ControlResult> {
    return this.send(MavCmd.RUN_PREARM_CHECKS, prearmParams)
  }

  /**
   * Sends a COMMAND_INT once, as `send` does a COMMAND_LONG.
   *
   * @param command the MAV_CMD
   * @param position the frame, x, y and z
   * @param params the first four parameters
   * @returns what the vehicle said
   */
  private sendInt(command: number, position: CommandPosition, params: number[]): Promise<ControlResult> {
    return once(() => this.call.runInt(command, position, params))
  }

  /**
   * Sends the command once. A `TIMEOUT` (no ack) is the result `UNACKNOWLEDGED`, never an error and never sent
   * again; any
   * other error (the signal aborted it, parameters that can't be sent) is thrown, and the command MAY ALREADY HAVE
   * BEEN
   * SENT (and carried out) by then (not when the parameters were refused: they are made first).
   *
   * @param command the MAV_CMD
   * @param params makes its parameters (what it throws rejects the result, nothing sent)
   * @returns what the vehicle said
   */
  private send(command: number, params: () => number[]): Promise<ControlResult> {
    return once(() => this.call.run(command, params()))
  }
}
