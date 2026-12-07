// GUIDED, the mode a vehicle flies where the ground station says in: what is asked for on the map or by a button puts the vehicle
// in it first, as Mission Planner does.
import { modeFamilyOf } from '@flight-deck/contract'
import { type FlightContext, report } from './context'

/** The mode's number, by the kind of vehicle. */
const GUIDED: Readonly<Record<string, number>> = { copter: 4, plane: 15, rover: 15, sub: 4, tracker: 4 }

/** MAV_TYPE_QUADROTOR, until the vehicle has said what it is. */
const QUADROTOR = 2

/**
 * The vehicle's kind.
 *
 * @param ctx the context
 * @returns the kind
 */
function familyOf(ctx: FlightContext): string {
  return modeFamilyOf(ctx.vehicle.state.value.heartbeat?.type ?? QUADROTOR)
}

/**
 * Whether the vehicle is a plane.
 *
 * @param ctx the context
 * @returns true when it is
 */
export function isPlane(ctx: FlightContext): boolean {
  return familyOf(ctx) === 'plane'
}

/**
 * Whether the vehicle is in GUIDED.
 *
 * @param ctx the context
 * @returns true when it is
 */
export function inGuided(ctx: FlightContext): boolean {
  return ctx.vehicle.state.value.heartbeat?.mode === GUIDED[familyOf(ctx)]
}

/**
 * Puts the vehicle in GUIDED, unless it is.
 *
 * @param ctx the context
 * @returns whether it is in it
 */
export async function takeGuided(ctx: FlightContext): Promise<boolean> {
  const mode = GUIDED[familyOf(ctx)]
  if (mode === undefined) {
    return report(ctx, { ok: false, reasonKey: 'flight.reason.noMode' }).ok
  }

  return inGuided(ctx) || report(ctx, await ctx.vehicle.setMode(mode)).ok
}
