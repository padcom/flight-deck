// A landing as a fixed wing flies it: a circle (or a straight way) down to the height of the approach, the approach along the
// runway, and the touchdown; a QuadPlane comes the same way and lands upright at the end.
import { type Position, offsetPlace } from './geometry'
import { FRAME_ABOVE_HOME } from './model'
import { missionItem } from './survey'
import type { BareItem } from './wire'

/** MAV_CMD_DO_LAND_START, MAV_CMD_NAV_LOITER_TO_ALT, MAV_CMD_NAV_WAYPOINT, MAV_CMD_NAV_LAND and MAV_CMD_NAV_VTOL_LAND. */
const LAND_START = 189
const LOITER_TO_ALT = 31
const WAYPOINT = 16
const LAND = 21
const VTOL_LAND = 85

/** A landing. */
export interface Landing {
  /** Which way it lands (degrees from north). */
  heading: number
  /** How high the approach begins (m above home). */
  altitude: number
  /** How far from the touchdown the approach begins (m). */
  distance: number
  /** The circle that is flown down to that height (m); 0: it comes straight in. */
  radius: number
  /** Whether the circle is flown clockwise. */
  clockwise: boolean
  /** Whether it lands upright. */
  vtol: boolean
  /** Whether a return may land so too (ArduPilot does not arm with that unless RTL_AUTOLAND is on). */
  returns: boolean
}

/**
 * How far away an approach of a steepness begins.
 *
 * @param altitude its height (m)
 * @param slope its steepness (degrees)
 * @returns metres
 */
export function approachDistance(altitude: number, slope: number): number {
  return altitude / Math.tan(slope * Math.PI / 180)
}

/**
 * Where the approach begins.
 *
 * @param touchdown where it lands
 * @param landing how
 * @returns the place
 */
export function approachPlace(touchdown: Position, landing: Pick<Landing, 'heading' | 'distance'>): Position {
  return offsetPlace(touchdown, landing.distance, landing.heading + 180)
}

/**
 * A place and a height as an item has them.
 *
 * @param at the place
 * @param alt the height (m above home)
 * @returns the fields
 */
function placed(at: Position, alt: number): Partial<BareItem> {
  const [lat, lon] = [at.lat, at.lon].map(degrees => Math.round(degrees * 1e7) / 1e7)

  return { lat: lat!, lon: lon!, alt, frame: FRAME_ABOVE_HOME }
}

/**
 * The way to where the approach begins, the first place first.
 *
 * @param touchdown where it lands
 * @param landing how
 * @returns the items
 */
function wayIn(touchdown: Position, landing: Landing): BareItem[] {
  const { heading, altitude, distance, radius, clockwise } = landing
  const begin = approachPlace(touchdown, landing)
  if (radius > 0) {
    // (the circle touches the line of the approach where that begins, and is left along it)
    const centre = offsetPlace(begin, radius, heading + (clockwise ? 90 : -90))

    return [missionItem(LOITER_TO_ALT, { ...placed(centre, altitude), p2: clockwise ? radius : -radius, p4: 1 })]
  }

  return [offsetPlace(begin, distance, heading + 180), begin]
    .map(place => missionItem(WAYPOINT, { ...placed(place, altitude), p4: null }))
}

/**
 * The items of a landing.
 *
 * @param touchdown where it lands
 * @param landing how
 * @returns the items
 */
export function landingItems(touchdown: Position, landing: Landing): BareItem[] {
  const way = wayIn(touchdown, landing)
  const { lat, lon } = way[0]!

  return [
    ...landing.returns ? [missionItem(LAND_START, placed({ lat: lat!, lon: lon! }, landing.altitude))] : [],
    ...way,
    missionItem(landing.vtol ? VTOL_LAND : LAND, { ...placed(touchdown, 0), p4: null }),
  ]
}
