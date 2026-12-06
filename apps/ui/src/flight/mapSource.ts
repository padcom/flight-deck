// The live map's source (ui-map's MapSource) over the vehicle store: the vehicle's marker from its position (old when the
// position is), the trail of the positions it has had, and home.
import type { LatLon, MapSource } from '@flight-deck/ui-map'
import { Trail, markOf } from '@flight-deck/ui-map'
import { type Ref, computed, shallowRef, watch } from 'vue'
import type { VehicleStore } from '../backend/vehicle'
import { homeOf, positionOf } from './model'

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
 * @returns the source
 */
export function liveMapSource(store: Pick<VehicleStore, 'state'>, now: Readonly<Ref<number>>): LiveMapSource {
  const trail = new Trail()
  const path = shallowRef<readonly LatLon[]>([])
  const stop = watch(() => store.state.value.position, position => {
    if (position !== null && trail.add(position)) {
      path.value = trail.all
    }
  }, { immediate: true })

  return {
    kind: 'live',
    vehicle: computed(() => markOf(positionOf(store.state.value, Math.max(now.value, store.state.value.position?.at ?? 0)))),
    trail: path,
    home: computed(() => homeOf(store.state.value)),
    stop,
  }
}
