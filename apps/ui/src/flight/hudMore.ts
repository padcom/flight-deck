// What Flight Data's HUD draws besides its model: what the vehicle makes for, how it turns, how far it is beside its course.
import { type VehicleState, modeFamilyOf } from '@flight-deck/contract'
import type { HudMore } from '@flight-deck/ui-instruments'
import { type Units, inHeight, inLength, inSpeed } from '../units'

/** The modes a vehicle makes for something of its own accord in. */
const GUIDED_MODES = new Set(['AUTO', 'GUIDED', 'RTL', 'QRTL', 'SMART_RTL', 'LOITER', 'CRUISE', 'AUTO_RTL', 'CIRCLE', 'TAKEOFF'])

/** A number, if it is known. */
type Known = number | null | undefined

/**
 * A sum of what is known.
 *
 * @param value a number
 * @param error what is missing to the target
 * @returns the target, or undefined when either is not known
 */
function target(value: Known, error: Known): number | undefined {
  return typeof value === 'number' && typeof error === 'number' ? value + error : undefined
}

/**
 * What the vehicle makes for.
 *
 * @param s the vehicle's state
 * @param units the units
 * @returns it
 */
function targetsOf(s: VehicleState, units: Units): HudMore['targets'] {
  const { altError, speedError, navBearing } = s.values
  const { altRel, groundspeed } = { ...s.position, ...s.hud }

  return {
    altitude: inHeight(target(altRel, altError), units),
    // (0: a vehicle that steers by no air speed)
    speed: inSpeed(target(groundspeed, speedError === 0 ? null : speedError), units),
    heading: navBearing ?? undefined,
  }
}

/**
 * Whether a vehicle makes for something.
 *
 * @param heartbeat what it is doing
 * @returns true when it does
 */
function makesFor(heartbeat: VehicleState['heartbeat']): boolean {
  return heartbeat !== null && heartbeat.armed && GUIDED_MODES.has(heartbeat.modeName)
}

/** The modes a plane's least speed says nothing in: it hovers. */
const HOVERING = /^Q/u

/**
 * Whether a vehicle flies on its wings.
 *
 * @param heartbeat what it is doing
 * @returns true when it does
 */
function makesLift(heartbeat: VehicleState['heartbeat']): boolean {
  return heartbeat !== null && heartbeat.armed && modeFamilyOf(heartbeat.type) === 'plane' && !HOVERING.test(heartbeat.modeName)
}

/**
 * Whether a plane flies slower than it may.
 *
 * @param s the vehicle's state
 * @param least its least speed (m/s; 0: not known)
 * @returns true when it does
 */
export function isSlow(s: VehicleState, least: number): boolean {
  const { airspeed = Infinity } = { ...s.hud }

  return makesLift(s.heartbeat) && airspeed < least
}

/**
 * What the HUD draws besides its model.
 *
 * @param s the vehicle's state
 * @param units the units
 * @param now the time now (ms)
 * @returns it
 */
export function hudMoreOf(s: VehicleState, units: Units, now: number): HudMore {
  const always = { targets: {}, turn: s.attitude?.yawSpeed, time: new Date(now).toLocaleTimeString('en-GB') }

  return makesFor(s.heartbeat)
    ? { ...always, targets: targetsOf(s, units), crosstrack: inLength(s.values.xtrackError ?? undefined, units) }
    : always
}
