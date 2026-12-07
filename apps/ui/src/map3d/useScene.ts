// What the 3D map shows, as the app has it.
import { type RoutePoint, routeOf } from '@flight-deck/mission'
import type { LatLon } from '@flight-deck/ui-map'
import { type ComputedRef, type ShallowRef, computed, shallowRef, watch } from 'vue'
import { useTools } from '../backend/tools'
import { type VehicleStore, useVehicle } from '../backend/vehicle'
import { useCleared } from '../flight/track'
import { useHeld } from '../plan/held'
import { type High, flownTo, missionOf } from './route'
import type { Scene } from './scene'

/** What the vehicle says. */
type State = VehicleStore['state']['value']

/** A vehicle that hasn't said how it is turned. */
const LEVEL = { roll: 0, pitch: 0, yaw: 0 }

/**
 * Where the vehicle is, if it knows.
 *
 * @param state what it says
 * @returns the place
 */
function positionOf(state: State): State['position'] {
  const { position } = state

  return position !== null && (position.lat !== 0 || position.lon !== 0) ? position : null
}

/**
 * The vehicle, as it is drawn: its height counted from the ground at home, as the map has that, so that it is neither in the
 * ground nor over it when the two don't agree about the sea.
 *
 * @param state what it says
 * @param home how high the ground is at home (m above the sea)
 * @returns the vehicle; null while it isn't known where it is
 */
export function vehicleOf(state: State, home: number): Scene['vehicle'] {
  const position = positionOf(state)
  if (position === null) {
    return null
  }
  const { roll, pitch, yaw } = state.attitude ?? LEVEL

  return { lat: position.lat, lon: position.lon, alt: home + position.altRel, roll, pitch, yaw }
}

/**
 * How high the ground is at home, or where the vehicle or the mission is first seen.
 *
 * @param start where the mission begins
 * @returns metres above the sea
 */
function useHomeGround(start: () => LatLon | undefined): ShallowRef<number> {
  const { state } = useVehicle()
  const { ground } = useTools()
  const height = shallowRef(0)
  const first = computed(() => state.value.home ?? positionOf(state.value) ?? start())
  const asked = computed(() => {
    const at = first.value

    // (Rounded: it isn't asked again for every step of a vehicle whose home isn't known.)
    return at === undefined ? '' : `${at.lat.toFixed(3)} ${at.lon.toFixed(3)}`
  })
  watch(asked, async now => {
    const [known] = now === '' ? [] : await ground.heights([first.value!])
    if (asked.value === now) {
      height.value = known ?? 0
    }
  }, { immediate: true })

  return height
}

/**
 * The way the vehicle flies while this is shown.
 *
 * @param vehicle the vehicle
 * @param home how high the ground is at home (what was drawn before it was known is wrong)
 * @returns the way
 */
function useFlown(vehicle: ComputedRef<Scene['vehicle']>, home: ShallowRef<number>): ShallowRef<readonly High[]> {
  const flown = shallowRef<readonly High[]>([])
  watch(vehicle, at => {
    flown.value = at === null ? [] : flownTo(flown.value, at)
  }, { immediate: true })
  watch([useCleared(), home], () => {
    flown.value = []
  })

  return flown
}

/**
 * How high the ground is under a mission.
 *
 * @param route the mission's places
 * @returns the heights
 */
function useGrounds(route: ComputedRef<RoutePoint[]>): ShallowRef<(number | null)[]> {
  const { ground } = useTools()
  const grounds = shallowRef<(number | null)[]>([])
  watch(route, async places => {
    const heights = places.length === 0 ? [] : await ground.heights(places)
    if (route.value === places) {
      grounds.value = heights
    }
  }, { immediate: true })

  return grounds
}

/**
 * What is shown: the vehicle in the middle, or else the mission.
 *
 * @returns the scene; null while there is nothing to show
 */
export function useScene(): ComputedRef<Scene | null> {
  const { state } = useVehicle()
  const { plan } = useHeld()
  const route = computed(() => routeOf(plan.value.items))
  const home = useHomeGround(() => route.value[0])
  const grounds = useGrounds(route)
  const mission = computed(() => missionOf(route.value, grounds.value, home.value))
  const vehicle = computed(() => vehicleOf(state.value, home.value))
  const flown = useFlown(vehicle, home)

  return computed(() => {
    const target = vehicle.value ?? mission.value[0]

    return target === undefined ? null : { target, vehicle: vehicle.value, flown: flown.value, mission: mission.value }
  })
}
