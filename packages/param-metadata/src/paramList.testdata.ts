// A small vehicle for the tests of the list's helpers: twelve parameters of a copter, as Drone Configurator's mock vehicle has
// them (its fixtures), and the vehicle they are from.
import type { ListParam } from './paramList'

/** The vehicle the parameters are from. */
export const VEHICLE = { sysid: 1, compid: 1, type: 'QUADROTOR', autopilot: 'ARDUPILOTMEGA' } as const

/**
 * A parameter.
 *
 * @param id its name
 * @param kind whole number or float
 * @param type its type
 * @param value its value
 * @returns the parameter
 */
const p = (id: string, kind: ListParam['kind'], type: string, value: number): ListParam => ({ id, kind, type, value })

/** The parameters, in the vehicle's order. */
export const PARAMS: ListParam[] = [
  p('ARMING_CHECK', 'int', 'INT32', 1),
  p('BATT_CAPACITY', 'int', 'INT32', 5200),
  p('BATT_LOW_VOLT', 'real', 'REAL32', 10.5),
  p('FENCE_ENABLE', 'int', 'INT8', 0),
  p('FENCE_RADIUS', 'real', 'REAL32', 150),
  p('FS_THR_ENABLE', 'int', 'INT8', 1),
  p('LOIT_SPEED', 'real', 'REAL32', 1250),
  p('PILOT_SPEED_UP', 'int', 'INT16', 250),
  p('RTL_ALT', 'int', 'INT32', 1500),
  p('SERIAL0_BAUD', 'int', 'INT32', 115),
  p('SYSID_THISMAV', 'int', 'INT16', 1),
  p('WPNAV_SPEED', 'real', 'REAL32', 1000),
]
