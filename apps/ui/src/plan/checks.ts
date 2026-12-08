// Where the mission should not go, by what is round it: the fences of the planner, the limits the vehicle's parameters set, and
// the zones of the user's layers.
import { type AirZone, type Bounds, type Plan, type Problem, boundsProblems } from '@flight-deck/mission'
import { type Ref, computed } from 'vue'
import type { ParamStore } from '../backend/params'
import type { VehicleStore } from '../backend/vehicle'
import type { MapLayer } from '../map/layers'
import type { AreasState } from './areas'
import { radiusFrom } from './radii'
import type { PlanState } from './state'

/** What is round the mission. */
export interface Surroundings {
  /** The mission. */
  plan: Pick<PlanState, 'plan' | 'home'>
  /** The fences. */
  areas: Pick<AreasState, 'areas'>
  /** The vehicle's parameters. */
  params: Pick<ParamStore, 'values'>
  /** The vehicle. */
  vehicle: Pick<VehicleStore, 'state'>
  /** The user's layers. */
  layers: Ref<MapLayer[]>
}

/** The bits of FENCE_TYPE that say the altitude and the circle round home count, and that of FENCE_OPTIONS for any fence. */
const ALTITUDE = 1
const CIRCLE = 2
const UNION = 2

/**
 * The limits the vehicle's parameters set.
 *
 * @param values the parameters
 * @returns the limits
 */
export function limitsOf(values: ParamStore['values']['value']): Pick<Bounds, 'radius' | 'top' | 'union'> {
  const of = (name: string): number => values.get(name)?.value ?? 0
  const limit = (bit: number, name: string): number | null => (
    [of('FENCE_ENABLE') > 0, of('FENCE_TYPE') & bit, of(name) > 0].every(Boolean) ? of(name) : null
  )

  return {
    top: limit(ALTITUDE, 'FENCE_ALT_MAX'), radius: limit(CIRCLE, 'FENCE_RADIUS'), union: (of('FENCE_OPTIONS') & UNION) > 0,
  }
}

/**
 * The zones of layers.
 *
 * @param layers the layers
 * @returns the zones
 */
export function zonesOf(layers: readonly MapLayer[]): AirZone[] {
  return layers.filter(({ noFly, airspace }) => [noFly, airspace].includes(true)).flatMap(layer => (
    layer.shapes.filter(({ closed }) => closed)
      .map(({ name, points, floor, sea }) => ({ name: name ?? layer.name, points, floor, sea }))
  ))
}

/** MAV_CMD_DO_LAND_START. */
const LAND_START = 189

/**
 * The landings a Plane does not arm with: those for a return, while it does not return so.
 *
 * @param plan the mission
 * @param values the vehicle's parameters
 * @returns the problems
 */
export function landingProblems(plan: Plan, values: ParamStore['values']['value']): Problem[] {
  return values.get('RTL_AUTOLAND')?.value === 0
    ? plan.items.flatMap(({ id, command }, i) => (
      command === LAND_START ? [{ level: 'warning', itemId: id, key: 'landStart', params: { number: i + 1 } } as const] : []
    ))
    : []
}

/**
 * Looks at where the mission goes.
 *
 * @param round what is round it
 * @returns what is wrong
 */
export function createChecks(round: Surroundings): () => Problem[] {
  // (as a text: the vehicle's state is new many times a second, where home is is not)
  const home = computed(() => JSON.stringify(round.vehicle.state.value.home ?? round.plan.home.value))
  const limits = computed(() => limitsOf(round.params.values.value))
  const loiter = computed(() => radiusFrom(round.params.values.value, 'loiter')?.metres ?? 0)
  const zones = computed(() => zonesOf(round.layers.value))
  const landings = computed(() => landingProblems(round.plan.plan.value, round.params.values.value))
  const found = computed(() => boundsProblems(round.plan.plan.value, {
    ...limits.value, fences: round.areas.areas.value.fences, zones: zones.value, loiter: Math.abs(loiter.value),
    home: JSON.parse(home.value) as Bounds['home'],
  }))

  return () => [...landings.value, ...found.value]
}
