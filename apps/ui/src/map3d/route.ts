// What the 3D map draws over the ground: the way the vehicle flew, and the mission.
import { FRAME_ABSOLUTE, FRAME_TERRAIN, type RoutePoint } from '@flight-deck/mission'
import type { LatLon } from '@flight-deck/ui-map'

/** A place and how high it is. */
export interface High extends LatLon {
  /** How high (m above the sea). */
  alt: number
}

/** The most places of the way flown, and how far apart they are (° of latitude, about a metre; m). */
const [MOST, STEP, STEP_M] = [5000, 0.00001, 1]

/**
 * The way flown, with where the vehicle is now.
 *
 * @param way the way so far
 * @param at where it is
 * @returns the way (the same one when it didn't move)
 */
export function flownTo(way: readonly High[], at: High): readonly High[] {
  const last = way.at(-1)
  const still = last !== undefined
    && Math.max(Math.abs(last.lat - at.lat), Math.abs(last.lon - at.lon)) < STEP
    && Math.abs(last.alt - at.alt) < STEP_M

  return still ? way : [...way, { lat: at.lat, lon: at.lon, alt: at.alt }].slice(-MOST)
}

/**
 * How high above the sea the mission's places are.
 *
 * @param route the mission's places
 * @param grounds how high the ground is at each (null: not known)
 * @param home how high home is
 * @returns the places
 */
export function missionOf(route: readonly RoutePoint[], grounds: readonly (number | null)[], home: number): High[] {
  return route.map(({ lat, lon, alt, frame }, i) => {
    const bases: Record<number, number> = { [FRAME_ABSOLUTE]: 0, [FRAME_TERRAIN]: grounds[i] ?? home }

    return { lat, lon, alt: alt + (bases[frame] ?? home) }
  })
}
