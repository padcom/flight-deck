// The vehicle's radii of waypoints and loiters, which it keeps as parameters.
import { type ComputedRef, computed } from 'vue'
import { useParams } from '../backend/params'

/** A radius. */
export interface Radius {
  /** The parameter. */
  name: string
  /** Metres. */
  metres: number
  /** How many of the parameter's unit a metre is. */
  factor: number
}

/** The parameters of each, and how many of their units a metre is: the first the vehicle has counts. */
const NAMES = {
  waypoint: { WP_RADIUS_M: 1, WPNAV_RADIUS: 100, WP_RADIUS: 1 },
  loiter: { WP_LOITER_RAD: 1, CIRCLE_RADIUS_M: 1, CIRCLE_RADIUS: 100 },
} as const

/**
 * The radius of a kind.
 *
 * @param kind the kind
 * @returns the radius, or null when the vehicle has none or its parameters are not known
 */
export function useRadius(kind: keyof typeof NAMES): ComputedRef<Radius | null> {
  const { values } = useParams()

  return computed(() => {
    const found = Object.entries(NAMES[kind]).find(([name]) => values.value.has(name))

    return found === undefined ? null : { name: found[0], factor: found[1], metres: values.value.get(found[0])!.value / found[1] }
  })
}
