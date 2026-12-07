// The live map's source (ui-map's MapSource) over the vehicle store: the selected vehicle's marker from its position (old when
// the position is), moved by the frame path at every animation frame when there are frames, the trail of the positions it has
// had, and home.
import { type VehicleState, modeFamilyOf } from '@flight-deck/contract'
import type { LatLon, MapSource, VehicleMark } from '@flight-deck/ui-map'
import { Trail, markOf } from '@flight-deck/ui-map'
import { type Ref, computed, shallowRef, watch } from 'vue'
import type { FrameStore } from '../backend/frames'
import type { VehicleStore } from '../backend/vehicle'
import { homeOf, mapFrameOf, positionOf } from './model'

/** MAV_TYPE_HELICOPTER. */
const HELICOPTER = 4

/**
 * What kind of vehicle the marker shows.
 *
 * @param state the vehicle
 * @returns the kind, when it is known
 */
function kindOf(state: VehicleState): string | undefined {
  const type = state.heartbeat?.type

  return type === HELICOPTER ? 'heli' : type === undefined ? undefined : modeFamilyOf(type)
}

/**
 * The marker of a vehicle.
 *
 * @param state the vehicle
 * @param now the time (ms since 1970)
 * @returns the marker, or null without a position
 */
function vehicleMark(state: VehicleState, now: number): VehicleMark | null {
  const position = positionOf(state, Math.max(now, state.position?.at ?? 0))

  return markOf(position && { ...position, kind: kindOf(state) })
}

/** A live map source, and how it stops following the store. */
export interface LiveMapSource extends MapSource {
  /** Stops adding to the trail. */
  stop(): void
}

/**
 * The map source of the connected vehicle.
 *
 * @param store the vehicle store
 * @param now the time now (ms), for the age of the position
 * @param frames the frame path's frames (none: the marker is where the state says)
 * @param cleared the times the trail was cleared
 * @returns the source
 */
export function liveMapSource(
  store: Pick<VehicleStore, 'state'> & Partial<Pick<VehicleStore, 'selected'>>,
  now: Readonly<Ref<number>>,
  frames?: FrameStore,
  cleared?: Readonly<Ref<number>>,
): LiveMapSource {
  const trail = new Trail()
  const path = shallowRef<readonly LatLon[]>([])
  const stop = watch(() => store.state.value.position, position => {
    if (position !== null && trail.add(position)) {
      path.value = trail.all
    }
  }, { immediate: true })
  const stopClearing = watch(() => cleared?.value, () => {
    trail.reset()
    path.value = trail.all
  })

  return {
    kind: 'live',
    vehicle: computed(() => vehicleMark(store.state.value, now.value)),
    trail: path,
    home: computed(() => homeOf(store.state.value)),
    ...frames === undefined ? {} : { frame: () => mapFrameOf(frames.reader.vehicle(store.selected?.value ?? 0)) },
    stop: () => {
      stop()
      stopClearing()
    },
  }
}
