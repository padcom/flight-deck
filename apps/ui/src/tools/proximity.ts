// What the vehicle's sensors see around it, as it is drawn: the nose up.
import type { ProximityReading } from '@flight-deck/contract'

/** Something seen, drawn. */
export interface Arc {
  /** The arc (an SVG path), the edge of what is drawn 100 from the middle. */
  path: string
  /** Where its distance is written. */
  x: number
  /** And how far down. */
  y: number
  /** How far it is (m). */
  distance: number
  /** Whether it is of a scan (its distance is not written). */
  scan: boolean
  /** How near it is. */
  near: 'near' | 'mid' | 'far'
}

/** How far is drawn (m). */
export const RANGES = [5, 10, 20, 50, 100, 200]

/** How near something is near, and not far (m). */
const [NEAR, MID] = [2, 5]

/**
 * A point of what is drawn.
 *
 * @param way which way (° from the nose)
 * @param radius how far from the middle
 * @returns the point
 */
function pointAt(way: number, radius: number): [x: number, y: number] {
  const angle = way * Math.PI / 180

  return [Number((Math.sin(angle) * radius).toFixed(2)), Number((-Math.cos(angle) * radius).toFixed(2))]
}

/**
 * How near something is.
 *
 * @param distance how far (m)
 * @returns how near
 */
function nearness(distance: number): Arc['near'] {
  if (distance <= NEAR) {
    return 'near'
  }

  return distance <= MID ? 'mid' : 'far'
}

/**
 * How far is drawn, so that everything seen is.
 *
 * @param readings what is seen
 * @returns metres
 */
export function rangeOf(readings: readonly ProximityReading[]): number {
  const farthest = Math.max(0, ...readings.filter(({ way }) => typeof way === 'number').map(({ distance }) => distance))

  return RANGES.find(range => range >= farthest) ?? RANGES.at(-1)!
}

/**
 * What is seen around, as it is drawn.
 *
 * @param readings what is seen
 * @param range how far is drawn (m)
 * @returns the arcs
 */
export function arcsOf(readings: readonly ProximityReading[], range: number): Arc[] {
  return readings.flatMap(({ way, width, distance, scan }) => {
    if (typeof way !== 'number') {
      return []
    }
    const radius = Math.min(1, distance / range) * 100
    const [from, to] = [pointAt(way - width / 2, radius), pointAt(way + width / 2, radius)]
    const [x, y] = pointAt(way, Math.max(10, radius - 8))

    return [{
      path: `M${from.join(' ')}A${radius} ${radius} 0 0 1 ${to.join(' ')}`, x, y, distance, scan, near: nearness(distance),
    }]
  })
}
