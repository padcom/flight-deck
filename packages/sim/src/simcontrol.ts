// Arming, flight modes and pause/continue of the simulated autopilot, as ArduPilot Copter answers them (see arming.ts
// in @flight-deck/vehicle for the protocol):
//  - MAV_CMD_COMPONENT_ARM_DISARM: param1 1 arms, 0 disarms, anything else is UNSUPPORTED. An arm while a PreArm check
//    fails (`prearm`, the text of the check) is answered FAILED with "PreArm: <text>" in STATUSTEXT, unless param2 is
//    2989 OR 21196 (ArduPilot skips the checks for either on an ARM: the simulator counts both in `forcedArms`). A
//    disarm while flying (`flying`) is answered FAILED, unless param2 is 21196 (`forcedDisarms`). Arming a vehicle that
//    is armed, and disarming one that is not, is ACCEPTED (it changes nothing).
//  - MAV_CMD_DO_SET_MODE: param1 must have the custom-mode bit (else UNSUPPORTED), param2 is the Copter mode: an
//    unknown one, or one in `refusedModes`, is FAILED, with "Mode change failed" in STATUSTEXT.
//  - MAV_CMD_DO_PAUSE_CONTINUE: param1 0 pauses, 1 continues (anything else is DENIED); FAILED outside AUTO and GUIDED,
//    as Copter does.
//  - MAV_CMD_NAV_TAKEOFF: FAILED unless the vehicle is armed, on the ground (not `flying`) and in a mode with a user
//    takeoff that needs a position (`TAKEOFF_MODES`: GUIDED 4, LOITER 5, POSHOLD 16, ZIGZAG 24, and the guided ones
//    that inherit it: AVOID_ADSB 19, GUIDED_NOGPS 20, FOLLOW 23: ArduCopter mode.h `has_user_takeoff(true)`; param3 0
//    asks for horizontal navigation), and when param7 (the altitude above home) is not above 0, as Copter's
//    `do_user_takeoff_U_m` does (it says nothing in STATUSTEXT either); else ACCEPTED, and the vehicle is `flying` from
//    then on (a normal disarm is refused: `takeoffs` counts them, `takeoffAltitude` is the last param7). The simulator
//    does not model the climb or send a position.
//  - MAV_CMD_RUN_PREARM_CHECKS: TEMPORARILY_REJECTED while armed; else ACCEPTED, and when a check fails (`prearm`) its
//    "PreArm: ..." text is said (as ArduPilot does: the answer does not say whether the checks passed).
//  - MAV_CMD_DO_REPOSITION (COMMAND_INT; ArduCopter GCS_MAVLink_Copter.cpp:431): DENIED unless the vehicle is in GUIDED
//    (4) or param2 has the change-mode bit (then it changes to GUIDED), and for a latitude or longitude off the globe, a
//    NaN altitude or a frame it does not know; else ACCEPTED, and the vehicle flies to the target (`advance`) at
//    `groundSpeed`: it must be `flying` (taken off) to move.
//  - MAV_CMD_DO_CHANGE_SPEED: DENIED unless param2 (the speed) is above 0 and param1 is a speed type 0 to 3; ground and
//    air speed set `groundSpeed`.
//  - MAV_CMD_DO_SET_HOME (GCS_Common.cpp:5491): param1 1, or latitude and longitude both 0, sets HOME to where the
//    vehicle is; param1 0 with a place sets that place (a COMMAND_INT carries degrees times 1e7, a COMMAND_LONG
//    degrees); any other param1 is FAILED, a place off the globe DENIED, and FAILED while `noEkfOrigin` is on
//    (ArduCopter commands.cpp:58). Home's altitude (`homeAmsl`, above sea level) moves with it: the vehicle's height
//    above home (`height`) and its target's change by the difference, as the vehicle's own do.
// The vehicle's position (`lat`, `lon` in degrees times 1e7, `height` in metres above home) starts at home, climbs to a
// takeoff's altitude and goes to a reposition's target when `advance` is called (the simulator calls it at each tick).
// What a test reads: `arms`, `disarms`, `forcedArms`, `forcedDisarms`, `modeChanges`, `paused`, `commands`,
// `lastParam2` (of the last COMPONENT_ARM_DISARM). Faults for tests: `swallowAcks` (the next commands are carried out
// and not acknowledged: an ack lost on the link).
// With nothing set the vehicle arms by itself at its third tick (what the simulator always did) and flies STABILIZE
// (disarmed) / LOITER (armed).
import {
  CommandAck, CommandInt, CommandLong, MavCmd, MavResult, MavSeverity, StatusText, type MavLinkConnection,
  type Received,
} from '@flight-deck/mavlink'
import { MAGIC_FORCE_DISARM, MAGIC_SKIP_CHECKS } from '@flight-deck/vehicle'

/** ArduPilot's magic number of COMPONENT_ARM_DISARM param2 that skips the checks (arming.ts). */
const SKIP_CHECKS = MAGIC_SKIP_CHECKS

/** ArduPilot's magic number of COMPONENT_ARM_DISARM param2 that forces a disarm (and skips the checks of an arm). */
const FORCE_DISARM = MAGIC_FORCE_DISARM

/** The Copter modes (ArduCopter `Mode::Number`) the simulated vehicle knows. */
const COPTER_MODES: number[] = [0, 1, 2, 3, 4, 5, 6, 7, 9, 11, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27]

/**
 * The Copter modes that take off on NAV_TAKEOFF with param3 0 (horizontal navigation required): GUIDED (4), LOITER (5),
 * POSHOLD (16), ZIGZAG (24), and the modes that are guided ones and inherit its takeoff: AVOID_ADSB (19), GUIDED_NOGPS
 * (20), FOLLOW (23).
 */
const TAKEOFF_MODES: number[] = [4, 5, 16, 24, 19, 20, 23]

/**
 * The frames of MAV_FRAME a reposition may name. 0 (GLOBAL) and 5 (GLOBAL_INT) give the altitude above SEA LEVEL; 3
 * (GLOBAL_RELATIVE_ALT) and 6 (GLOBAL_RELATIVE_ALT_INT) above HOME; 10 and 11 (terrain) are taken as above home (the
 * simulator has no terrain).
 */
const KNOWN_FRAMES: number[] = [0, 3, 5, 6, 10, 11]

/** The frames that give the altitude above sea level. */
const AMSL_FRAMES: number[] = [0, 5]

/**
 * The frames in which an altitude of 0 means "the current altitude": the ones above home (Location.cpp:548: `alt == 0
 * && relative_alt`).
 */
const RELATIVE_FRAMES: number[] = [3, 6]

/** Metres of a degree of latitude. */
const METRES_PER_DEGREE = 111320

/** The climb rate of the simulated vehicle (m/s). */
const CLIMB_MS = 2.5

/** Degrees times 1e7 in a degree. */
const E7 = 10000000

/** A place a command names: degrees times 1e7, and an altitude in the command's frame. */
interface Place {
  /** Latitude (degrees times 1e7). */
  latitude: number
  /** Longitude (degrees times 1e7). */
  longitude: number
  /** Altitude (m). */
  altitude: number
}

/**
 * The whole number a float parameter holds, as Pikoc's `as int` makes it (towards 0; NaN is 0).
 *
 * @param value the parameter
 * @returns the number
 */
function whole(value: number): number {
  return Math.trunc(value) || 0
}

/**
 * Whether a latitude and a longitude are on the globe.
 *
 * @param latitude degrees times 1e7
 * @param longitude degrees times 1e7
 * @returns true when on it
 */
function onGlobe(latitude: number, longitude: number): boolean {
  return Math.abs(latitude) <= 900000000 && Math.abs(longitude) <= 1800000000
}

/**
 * Whether ArduPilot's `Location::sanitize` (Location.cpp:541 and :548) takes the target for "where the vehicle is": a
 * latitude and longitude of 0 and 0, or an altitude of 0 in a frame above home.
 *
 * @param frame the MAV_FRAME
 * @param place the target
 * @returns true when it does (a reposition is DENIED)
 */
function sanitizedAway(frame: number, place: Place): boolean {
  return (place.latitude === 0 && place.longitude === 0) || (place.altitude === 0 && RELATIVE_FRAMES.includes(frame))
}

/**
 * Whether a reposition's target is one the vehicle takes: on the globe, an altitude that is a number, a known frame.
 *
 * @param frame the MAV_FRAME
 * @param place the target
 * @returns true when taken
 */
function validTarget(frame: number, place: Place): boolean {
  return onGlobe(place.latitude, place.longitude) && !Number.isNaN(place.altitude) && KNOWN_FRAMES.includes(frame)
    && !sanitizedAway(frame, place)
}

/**
 * Whether a change of speed is refused: the speed is not above 0, or the type is not 0 to 3.
 *
 * @param kind the speed type
 * @param speed the speed
 * @returns true when DENIED
 */
function speedRefused(kind: number, speed: number): boolean {
  return !(speed > 0) || kind < 0 || kind > 3
}

/**
 * Whether a set of home asks for where the vehicle is: param1 1, or both coordinates 0.
 *
 * @param param1 param1
 * @param latitude degrees times 1e7
 * @param longitude degrees times 1e7
 * @returns true when it does
 */
function hereAsked(param1: number, latitude: number, longitude: number): boolean {
  return param1 === 1 || (latitude === 0 && longitude === 0)
}

/**
 * Degrees as degrees times 1e7 (a COMMAND_LONG carries degrees).
 *
 * @param degrees the degrees
 * @returns degrees times 1e7
 */
function e7(degrees: number): number {
  return whole(Math.round(degrees * E7))
}

/** The simulated autopilot's arming, mode and pause. */
export class SimControl {
  /** -1: the vehicle arms by itself (`auto`); 0: disarmed; 1: armed. */
  armedSet = -1
  /** -1: LOITER when armed and STABILIZE when not; else the Copter mode. */
  modeSet = -1
  /** Whether the vehicle is flying (a disarm is refused then, unless it is forced). */
  flying = false
  /** The text of a pre-arm check that fails ("" when none does): an arm is refused with "PreArm: <text>". */
  prearm = ''
  /** Modes the vehicle refuses to change to (FAILED). */
  refusedModes: number[] = []
  /** Whether the vehicle is paused (DO_PAUSE_CONTINUE). */
  paused = false
  /** How many of the next commands are carried out and not acknowledged. */
  swallowAcks = 0
  /** Whether each answer is preceded by an IN_PROGRESS ack, the final one coming 40 ms later. */
  inProgressFirst = false
  /** How many commands came (the ones that were carried out). */
  commands = 0
  /** How many arms. */
  arms = 0
  /** How many disarms. */
  disarms = 0
  /** Takeoffs that were accepted. */
  takeoffs = 0
  /** The altitude (m above home) of the last takeoff (0: none). */
  takeoffAltitude = 0
  /** How many arms skipped the checks. */
  forcedArms = 0
  /** How many disarms were forced. */
  forcedDisarms = 0
  /** How many changes of mode. */
  modeChanges = 0
  /** The param2 of the last COMPONENT_ARM_DISARM (-1: none came). */
  lastParam2 = -1
  /** Where the vehicle is: latitude in degrees times 1e7. It starts at home. */
  lat = 522297000
  /** Longitude in degrees times 1e7. */
  lon = 210122000
  /** Metres above home. */
  height = 0
  /** Where HOME is: latitude in degrees times 1e7. */
  homeLat = 522297000
  /** Home's longitude in degrees times 1e7. */
  homeLon = 210122000
  /** How high home is above sea level (m): every height above home is from it. */
  homeAmsl = 100
  /** Whether there is a place the vehicle flies to (a reposition, a takeoff's altitude): none until one is accepted. */
  hasTarget = false
  /** The target's latitude (degrees times 1e7). */
  targetLat = 0
  /** The target's longitude (degrees times 1e7). */
  targetLon = 0
  /** The target's height above home (m). */
  targetHeight = 0
  /** The ground speed of the guided mode (m/s). */
  groundSpeed = 5
  /** How many repositions were accepted. */
  repositions = 0
  /** How many changes of speed were accepted. */
  speedChanges = 0
  /** How many sets of home were accepted. */
  homeSets = 0
  /** Whether the vehicle has no EKF origin yet: a set of home is FAILED. */
  noEkfOrigin = false
  private readonly longCommands = new Map<number, (m: CommandLong) => number>([
    [MavCmd.COMPONENT_ARM_DISARM, m => this.armOrDisarm(whole(m.param1), whole(m.param2))],
    [MavCmd.DO_SET_MODE, m => this.setMode(whole(m.param1), whole(m.param2))],
    [MavCmd.DO_PAUSE_CONTINUE, m => this.pauseOrContinue(whole(m.param1))],
    [MavCmd.NAV_TAKEOFF, m => this.takeOff(m.param7)],
    [MavCmd.DO_CHANGE_SPEED, m => this.changeSpeed(whole(m.param1), m.param2)],
    [MavCmd.DO_SET_HOME, m => this.setHome(m.param1, e7(m.param5), e7(m.param6), m.param7)],
    [MavCmd.RUN_PREARM_CHECKS, () => this.runPrearm()],
  ])

  private readonly intCommands = new Map<number, (m: CommandInt) => number>([
    [MavCmd.DO_REPOSITION, m => this.reposition(whole(m.param2), m.frame, {
      latitude: m.param5, longitude: m.param6, altitude: m.param7,
    })],
    [MavCmd.DO_SET_HOME, m => this.setHome(m.param1, m.param5, m.param6, m.param7)],
  ])

  /**
   * The arming, mode and pause of a simulated vehicle.
   *
   * @param conn the vehicle's connection
   * @param auto whether the vehicle has armed by itself (while nothing armed or disarmed it)
   * @param forMe whether a message to a system and component is for this vehicle
   */
  constructor(
    readonly conn: MavLinkConnection,
    readonly auto: () => boolean,
    readonly forMe: (system: number, component: number) => boolean,
  ) {}

  /** Back to what a vehicle that has just booted is (it is disarmed, in its first mode). */
  reset(): void {
    this.armedSet = -1
    this.modeSet = -1
    this.flying = false
    this.paused = false
    this.lat = this.homeLat
    this.lon = this.homeLon
    this.height = 0
    this.hasTarget = false
  }

  /**
   * Whether the vehicle is armed now.
   *
   * @returns true when armed
   */
  isArmed(): boolean {
    if (this.armedSet >= 0) {
      return this.armedSet === 1
    }

    return this.auto()
  }

  /**
   * The Copter mode (the heartbeat's custom mode).
   *
   * @returns the mode
   */
  mode(): number {
    if (this.modeSet >= 0) {
      return this.modeSet
    }

    return this.isArmed() ? 5 : 0
  }

  /**
   * Handles one message.
   *
   * @param r the message
   * @returns whether it was one of the commands this handles
   */
  handle(r: Received): boolean {
    const m = r.message
    if (m instanceof CommandInt) {
      return this.handleInt(m)
    }
    if (m instanceof CommandLong) {
      return this.handleLong(m)
    }

    return false
  }

  /**
   * Moves the vehicle for `seconds`: it climbs to the target's height at 2.5 m/s and flies to the target's place at
   * `groundSpeed`, once it has taken off. A vehicle that is not flying stays where it is.
   *
   * @param seconds how long
   */
  advance(seconds: number): void {
    if (!this.flying || !this.hasTarget) {
      return
    }
    this.climb(seconds)
    this.fly(seconds)
  }

  /**
   * A COMMAND_LONG.
   *
   * @param m the command
   * @returns whether it was one of those this handles
   */
  private handleLong(m: CommandLong): boolean {
    const run = this.longCommands.get(m.command)
    if (run === undefined) {
      return false
    }
    if (this.forMe(m.targetSystem, m.targetComponent)) {
      this.commands += 1
      this.answer(m.command, run(m))
    }

    return true
  }

  /**
   * A COMMAND_INT: the reposition and the set of home.
   *
   * @param m the command
   * @returns whether it was one of those
   */
  private handleInt(m: CommandInt): boolean {
    const run = this.intCommands.get(m.command)
    if (run === undefined) {
      return false
    }
    if (this.forMe(m.targetSystem, m.targetComponent)) {
      this.commands += 1
      this.answer(m.command, run(m))
    }

    return true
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
   * The ack of a command: lost (`swallowAcks`), after an IN_PROGRESS (`inProgressFirst`) or at once.
   *
   * @param command the MAV_CMD
   * @param result the MAV_RESULT
   */
  private answer(command: number, result: number): void {
    if (this.swallowAcks > 0) {
      this.swallowAcks -= 1

      return
    }
    if (this.inProgressFirst) {
      this.ack(command, MavResult.IN_PROGRESS)
      setTimeout(() => this.ack(command, result), 40)

      return
    }
    this.ack(command, result)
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
   * COMPONENT_ARM_DISARM.
   *
   * @param arm param1
   * @param magic param2
   * @returns the MAV_RESULT
   */
  private armOrDisarm(arm: number, magic: number): number {
    this.lastParam2 = magic

    if (arm === 1) {
      return this.arm(magic)
    }

    return arm === 0 ? this.disarm(magic) : MavResult.UNSUPPORTED
  }

  /**
   * An arm. ArduPilot (GCS_Common.cpp, 4.7.2) skips the pre-arm checks of an ARM when param2 is 2989 OR 21196.
   *
   * @param magic param2
   * @returns the MAV_RESULT
   */
  private arm(magic: number): number {
    if (this.isArmed()) {
      return MavResult.ACCEPTED
    }
    const skips = [SKIP_CHECKS, FORCE_DISARM].includes(magic)
    if (this.prearmBlocks(skips)) {
      return MavResult.FAILED
    }
    if (skips) {
      this.forcedArms += 1
    }
    this.armedSet = 1
    this.arms += 1

    return MavResult.ACCEPTED
  }

  /**
   * Whether a failing pre-arm check refuses an arm (and says so).
   *
   * @param skips whether the arm skips the checks
   * @returns true when refused
   */
  private prearmBlocks(skips: boolean): boolean {
    if (this.prearm !== '' && !skips) {
      this.say(`PreArm: ${this.prearm}`)

      return true
    }

    return false
  }

  /**
   * A disarm: refused while flying unless it is forced.
   *
   * @param magic param2
   * @returns the MAV_RESULT
   */
  private disarm(magic: number): number {
    if (!this.isArmed()) {
      return MavResult.ACCEPTED
    }
    if (this.flying && magic !== FORCE_DISARM) {
      this.say('Disarm: vehicle is flying')

      return MavResult.FAILED
    }
    this.disarmNow(magic)

    return MavResult.ACCEPTED
  }

  /**
   * The vehicle disarms (and lands).
   *
   * @param magic param2
   */
  private disarmNow(magic: number): void {
    if (magic === FORCE_DISARM) {
      this.forcedDisarms += 1
    }
    this.armedSet = 0
    this.flying = false
    this.disarms += 1
  }

  /**
   * DO_SET_MODE.
   *
   * @param baseMode param1 (the custom-mode bit must be on)
   * @param custom param2: the Copter mode
   * @returns the MAV_RESULT
   */
  private setMode(baseMode: number, custom: number): number {
    if ((baseMode & 1) === 0) {
      return MavResult.UNSUPPORTED
    }
    if (!COPTER_MODES.includes(custom) || this.refusedModes.includes(custom)) {
      this.say('Mode change failed')

      return MavResult.FAILED
    }
    this.modeSet = custom
    this.modeChanges += 1

    return MavResult.ACCEPTED
  }

  /**
   * DO_PAUSE_CONTINUE.
   *
   * @param flag param1: 0 pauses, 1 continues
   * @returns the MAV_RESULT
   */
  private pauseOrContinue(flag: number): number {
    if (![0, 1].includes(flag)) {
      return MavResult.DENIED
    }
    if (![3, 4].includes(this.mode())) {
      this.say('Pause/continue: not in AUTO or GUIDED')

      return MavResult.FAILED
    }
    this.paused = flag === 0

    return MavResult.ACCEPTED
  }

  /**
   * Whether the vehicle can take off: armed, on the ground, in a mode that can take off with a position, and the
   * altitude above 0.
   *
   * @param altitude param7
   * @returns true when it can
   */
  private canTakeOff(altitude: number): boolean {
    return this.isArmed() && !this.flying && TAKEOFF_MODES.includes(this.mode()) && altitude > 0
  }

  /**
   * NAV_TAKEOFF. ArduPilot (takeoff.cpp `do_user_takeoff_U_m`, mode.h `has_user_takeoff`): FAILED unless the vehicle is
   * armed, on the ground and in a mode that can take off with a position (GUIDED, LOITER, POSHOLD, ZIGZAG, AVOID_ADSB,
   * GUIDED_NOGPS, FOLLOW), and the altitude is above 0; ACCEPTED then, and the vehicle is flying.
   *
   * @param altitude param7: metres above home
   * @returns the MAV_RESULT
   */
  private takeOff(altitude: number): number {
    if (!this.canTakeOff(altitude)) {
      return MavResult.FAILED
    }
    this.flying = true
    this.takeoffs += 1
    this.takeoffAltitude = altitude
    this.hasTarget = true
    this.targetLat = this.lat
    this.targetLon = this.lon
    this.targetHeight = altitude

    return MavResult.ACCEPTED
  }

  /**
   * Whether a reposition is DENIED: outside GUIDED without the change-mode bit, or a target the vehicle does not take.
   *
   * @param flags param2
   * @param frame the MAV_FRAME
   * @param place the target
   * @returns true when DENIED
   */
  private repositionRefused(flags: number, frame: number, place: Place): boolean {
    return (this.mode() !== 4 && (flags & 1) === 0) || !validTarget(frame, place)
  }

  /**
   * DO_REPOSITION. ArduPilot (GCS_MAVLink_Copter.cpp:431): DENIED outside GUIDED unless param2 has the change-mode bit,
   * for a place off the globe, a NaN altitude and an unknown frame, and (`Location::sanitize`, Location.cpp:541 and
   * :548, from GCS_MAVLink_Copter.cpp:444) for a latitude and longitude of 0 and 0 and for an altitude of 0 in a frame
   * above home; else the destination is loaded (ACCEPTED), and the mode is GUIDED.
   *
   * @param flags param2
   * @param frame the MAV_FRAME
   * @param place the target (param5, param6, param7)
   * @returns the MAV_RESULT
   */
  private reposition(flags: number, frame: number, place: Place): number {
    if (this.repositionRefused(flags, frame, place)) {
      return MavResult.DENIED
    }
    if (this.mode() !== 4) {
      this.modeSet = 4
      this.modeChanges += 1
    }
    this.hasTarget = true
    this.targetLat = place.latitude
    this.targetLon = place.longitude
    this.targetHeight = AMSL_FRAMES.includes(frame) ? place.altitude - this.homeAmsl : place.altitude
    this.repositions += 1

    return MavResult.ACCEPTED
  }

  /**
   * DO_CHANGE_SPEED. ArduPilot (GCS_MAVLink_Copter.cpp:633): DENIED unless the speed is above 0 and the type is 0 to 3.
   *
   * @param kind param1: the speed type
   * @param speed param2
   * @returns the MAV_RESULT
   */
  private changeSpeed(kind: number, speed: number): number {
    if (speedRefused(kind, speed)) {
      return MavResult.DENIED
    }
    if (kind <= 1) {
      this.groundSpeed = speed
    }
    this.speedChanges += 1

    return MavResult.ACCEPTED
  }

  /**
   * Why a set of home to a place given is refused: param1 not 0 (FAILED), a place off the globe (DENIED).
   *
   * @param param1 param1
   * @param latitude degrees times 1e7
   * @param longitude degrees times 1e7
   * @returns the MAV_RESULT, 0 (ACCEPTED) when it is not refused
   */
  private placeRefusal(param1: number, latitude: number, longitude: number): number {
    if (param1 !== 0) {
      return MavResult.FAILED
    }

    return onGlobe(latitude, longitude) ? MavResult.ACCEPTED : MavResult.DENIED
  }

  /**
   * DO_SET_HOME. ArduPilot (GCS_Common.cpp:5491): param1 1, or both coordinates 0, is where the vehicle is; param1 0 is
   * the place given; else FAILED.
   *
   * @param param1 param1
   * @param latitude degrees times 1e7
   * @param longitude degrees times 1e7
   * @param altitudeAmsl metres above sea level
   * @returns the MAV_RESULT
   */
  private setHome(param1: number, latitude: number, longitude: number, altitudeAmsl: number): number {
    if (hereAsked(param1, latitude, longitude)) {
      return this.changeHome(this.lat, this.lon, this.homeAmsl + this.height)
    }
    const refusal = this.placeRefusal(param1, latitude, longitude)
    if (refusal !== MavResult.ACCEPTED) {
      return refusal
    }

    return this.changeHome(latitude, longitude, altitudeAmsl)
  }

  /**
   * Moves HOME to a place and a height above sea level. What is above home is from the new home: the vehicle (and its
   * target) are where they were above sea level, so their heights above home change by the difference.
   *
   * @param latitude degrees times 1e7
   * @param longitude degrees times 1e7
   * @param amsl metres above sea level
   * @returns the MAV_RESULT
   */
  private changeHome(latitude: number, longitude: number, amsl: number): number {
    if (this.noEkfOrigin) {
      this.say('Home: no EKF origin')

      return MavResult.FAILED
    }
    const shift = amsl - this.homeAmsl
    this.homeLat = latitude
    this.homeLon = longitude
    this.homeAmsl = amsl
    this.height -= shift
    this.targetHeight -= shift
    this.homeSets += 1

    return MavResult.ACCEPTED
  }

  /**
   * Climbs (or sinks) towards the target's height at 2.5 m/s.
   *
   * @param seconds how long
   */
  private climb(seconds: number): void {
    const step = CLIMB_MS * seconds
    if (Math.abs(this.targetHeight - this.height) <= step) {
      this.height = this.targetHeight
    } else {
      this.height += this.targetHeight > this.height ? step : -step
    }
  }

  /**
   * Flies towards the target's place at `groundSpeed`.
   *
   * @param seconds how long
   */
  private fly(seconds: number): void {
    const north = (this.targetLat - this.lat) / E7 * METRES_PER_DEGREE
    const east = (this.targetLon - this.lon) / E7 * METRES_PER_DEGREE * Math.cos(this.lat / E7 * Math.PI / 180)
    const distance = Math.sqrt(north * north + east * east)
    const step = this.groundSpeed * seconds
    if (distance <= step) {
      this.lat = this.targetLat
      this.lon = this.targetLon

      return
    }
    const along = step / distance
    this.lat += Math.round(north * along / METRES_PER_DEGREE * E7)
    this.lon += Math.round(east * along / (METRES_PER_DEGREE * Math.cos(this.lat / E7 * Math.PI / 180)) * E7)
  }

  /**
   * RUN_PREARM_CHECKS. ArduPilot (GCS_Common.cpp `handle_command_run_prearm_checks`): TEMPORARILY_REJECTED while armed,
   * else it runs the checks, which print their "PreArm: ..." texts, and answers ACCEPTED whatever they found.
   *
   * @returns the MAV_RESULT
   */
  private runPrearm(): number {
    if (this.isArmed()) {
      return MavResult.TEMPORARILY_REJECTED
    }
    if (this.prearm !== '') {
      this.say(`PreArm: ${this.prearm}`)
    }

    return MavResult.ACCEPTED
  }
}
