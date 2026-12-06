// The connected vehicle as a parameter file or a snapshot names it (param-metadata's VehicleInfo): its system id, its
// autopilot's component id, and MAV_TYPE and MAV_AUTOPILOT by their names in MAVLink's common.xml (the UI does not import the
// MAVLink packages: the names of the kinds a ground station meets are here).
import type { LinkState, VehicleState } from '@flight-deck/contract'
import type { VehicleInfo } from '@flight-deck/param-metadata'

/** MAV_TYPE's names, by number. */
const TYPES: Readonly<Record<number, string>> = {
  1: 'FIXED_WING', 2: 'QUADROTOR', 3: 'COAXIAL', 4: 'HELICOPTER', 10: 'GROUND_ROVER', 11: 'SURFACE_BOAT', 12: 'SUBMARINE',
  13: 'HEXAROTOR', 14: 'OCTOROTOR', 15: 'TRICOPTER', 19: 'VTOL_TAILSITTER_DUOROTOR', 20: 'VTOL_TAILSITTER_QUADROTOR',
  21: 'VTOL_TILTROTOR', 22: 'VTOL_FIXEDROTOR', 23: 'VTOL_TAILSITTER', 24: 'VTOL_TILTWING', 29: 'DODECAROTOR', 35: 'DECAROTOR',
}

/** MAV_AUTOPILOT's names, by number. */
const AUTOPILOTS: Readonly<Record<number, string>> = { 0: 'GENERIC', 3: 'ARDUPILOTMEGA', 12: 'PX4' }

/** The component id of an autopilot (MAV_COMP_ID_AUTOPILOT1). */
const AUTOPILOT_COMPONENT = 1

/**
 * A number's name in an enumeration, or the enumeration's name and the number for one not here.
 *
 * @param names the names, by number
 * @param n the number
 * @param enumeration the enumeration's name
 * @returns the name
 */
function nameIn(names: Readonly<Record<number, string>>, n: number, enumeration: string): string {
  return names[n] ?? `${enumeration}_${n}`
}

/**
 * The connected vehicle as a file names it.
 *
 * @param link the link
 * @param state the vehicle's state
 * @returns the vehicle, or undefined when none is connected and heard from
 */
export function vehicleInfoOf(link: LinkState, state: VehicleState): VehicleInfo | undefined {
  const { heartbeat } = state
  if (link.kind !== 'connected' || heartbeat === null) {
    return undefined
  }

  return {
    sysid: link.system,
    compid: AUTOPILOT_COMPONENT,
    type: nameIn(TYPES, heartbeat.type, 'MAV_TYPE'),
    autopilot: nameIn(AUTOPILOTS, heartbeat.autopilot, 'MAV_AUTOPILOT'),
  }
}
