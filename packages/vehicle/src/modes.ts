// ArduPilot's flight modes by vehicle (the custom_mode of HEARTBEAT: ArduCopter's, ArduPlane's, Rover's and ArduSub's mode
// numbers, as MAVLink's ardupilotmega.xml COPTER_MODE, PLANE_MODE, ROVER_MODE and SUB_MODE name them; modes.test.ts holds them
// to the generated dialect). Plain data with no imports, so the renderer may have it through the contract
// (`@flight-deck/vehicle/modes`) without the MAVLink packages: the Flight Modes page's choices when the parameters' own
// descriptions are not there.

/** A flight mode: its number and its name (`LOITER`). */
export interface ModeOption {
  /** The custom mode number. */
  value: number
  /** Its name, as MAVLink spells it. */
  name: string
}

/** Which mode table a vehicle uses. */
export type ModeFamily = 'copter' | 'plane' | 'rover' | 'sub'

/** ArduCopter's modes (COPTER_MODE). */
const COPTER: Readonly<Record<number, string>> = {
  0: 'STABILIZE',
  1: 'ACRO',
  2: 'ALT_HOLD',
  3: 'AUTO',
  4: 'GUIDED',
  5: 'LOITER',
  6: 'RTL',
  7: 'CIRCLE',
  9: 'LAND',
  11: 'DRIFT',
  13: 'SPORT',
  14: 'FLIP',
  15: 'AUTOTUNE',
  16: 'POSHOLD',
  17: 'BRAKE',
  18: 'THROW',
  19: 'AVOID_ADSB',
  20: 'GUIDED_NOGPS',
  21: 'SMART_RTL',
  22: 'FLOWHOLD',
  23: 'FOLLOW',
  24: 'ZIGZAG',
  25: 'SYSTEMID',
  26: 'AUTOROTATE',
  27: 'AUTO_RTL',
  28: 'TURTLE',
  29: 'RATE_ACRO',
}

/** ArduPlane's modes (PLANE_MODE). */
const PLANE: Readonly<Record<number, string>> = {
  0: 'MANUAL',
  1: 'CIRCLE',
  2: 'STABILIZE',
  3: 'TRAINING',
  4: 'ACRO',
  5: 'FLY_BY_WIRE_A',
  6: 'FLY_BY_WIRE_B',
  7: 'CRUISE',
  8: 'AUTOTUNE',
  10: 'AUTO',
  11: 'RTL',
  12: 'LOITER',
  13: 'TAKEOFF',
  14: 'AVOID_ADSB',
  15: 'GUIDED',
  16: 'INITIALIZING',
  17: 'QSTABILIZE',
  18: 'QHOVER',
  19: 'QLOITER',
  20: 'QLAND',
  21: 'QRTL',
  22: 'QAUTOTUNE',
  23: 'QACRO',
  24: 'THERMAL',
  25: 'LOITER_ALT_QLAND',
  26: 'AUTOLAND',
}

/** Rover's modes (ROVER_MODE). */
const ROVER: Readonly<Record<number, string>> = {
  0: 'MANUAL',
  1: 'ACRO',
  3: 'STEERING',
  4: 'HOLD',
  5: 'LOITER',
  6: 'FOLLOW',
  7: 'SIMPLE',
  8: 'DOCK',
  9: 'CIRCLE',
  10: 'AUTO',
  11: 'RTL',
  12: 'SMART_RTL',
  15: 'GUIDED',
  16: 'INITIALIZING',
}

/** ArduSub's modes (SUB_MODE). */
const SUB: Readonly<Record<number, string>> = {
  0: 'STABILIZE',
  1: 'ACRO',
  2: 'ALT_HOLD',
  3: 'AUTO',
  4: 'GUIDED',
  7: 'CIRCLE',
  9: 'SURFACE',
  16: 'POSHOLD',
  19: 'MANUAL',
  20: 'MOTORDETECT',
  21: 'SURFTRAK',
}

/** The tables, by family. */
const TABLES: Readonly<Record<ModeFamily, Readonly<Record<number, string>>>> = {
  copter: COPTER, plane: PLANE, rover: ROVER, sub: SUB,
}

/** The MAV_TYPEs of the planes (FIXED_WING and the VTOLs) and of the rovers (GROUND_ROVER, SURFACE_BOAT); SUBMARINE is 12. */
const PLANES = new Set([1, 19, 20, 21, 22, 23, 24, 25])
const ROVERS = new Set([10, 11])

/**
 * The mode table a vehicle uses: Plane's, Rover's, Sub's, else Copter's (every multirotor, the helicopter, anything else).
 *
 * @param type the vehicle's MAV_TYPE
 * @returns its family
 */
export function modeFamilyOf(type: number): ModeFamily {
  if (PLANES.has(type)) {
    return 'plane'
  }
  if (ROVERS.has(type)) {
    return 'rover'
  }

  return type === 12 ? 'sub' : 'copter'
}

/**
 * The modes of a vehicle, in number order.
 *
 * @param type the vehicle's MAV_TYPE
 * @returns its modes
 */
export function modeOptions(type: number): ModeOption[] {
  return Object.entries(TABLES[modeFamilyOf(type)]).map(([value, name]) => ({ value: Number(value), name }))
}

/**
 * The name of an ArduPilot mode.
 *
 * @param type the vehicle's MAV_TYPE
 * @param mode the custom mode number
 * @returns its name, or `MODE n` for one the vehicle's table does not have
 */
export function modeName(type: number, mode: number): string {
  return TABLES[modeFamilyOf(type)][mode] ?? `MODE ${mode}`
}
