<template>
  <div class="plan-map" :class="{ adding: picking }">
    <FlightMap ref="map" :tiles="tiles" :source="source" :follow-vehicle="false" :fit="fit" :pickable="picking" @pick="picked">
      <template #default="{ place, size, view }">
        <MapOverlay :source="source" :place="place" :size="size" />
        <AreaShapes :place="place" :size="size" polygon />
        <PlanOverlay v-show="layer === 'mission'" :place="place" :size="size" :view="view" />
        <AreaHandles v-if="layer !== 'mission'" :place="place" :size="size" :view="view" />
      </template>
    </FlightMap>
    <div v-if="layer === 'mission'" class="plan-map-bar" :class="{ adding }">
      <CommandButton command="mission.addOnMap" icon-position="left" :aria-pressed="adding" />
    </div>
  </div>
</template>

<script setup lang="ts">
// The map of the Flight Planner: Flight Data's (the same tiles and credit, the vehicle and home when there is one) with the
// mission over it. The map is taken to the mission when it is first shown, and when the whole mission is replaced (read, or
// opened); otherwise what the user pans to stays where it is. "Add waypoints on the map" is a mode of the map: while it is on, a
// click (not a drag) adds a waypoint there, after the selected item.
import { FlightMap, type LatLon, MapOverlay } from '@flight-deck/ui-map'
import { useTiles } from '../map/tiles'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useFrames } from '../backend/frames'
import { useVehicle } from '../backend/vehicle'
import { useNow } from '../flight/clock'
import { liveMapSource } from '../flight/mapSource'
import AreaHandles from './AreaHandles.vue'
import AreaShapes from './AreaShapes.vue'
import PlanOverlay from './PlanOverlay.vue'
import { useAreas } from './areas'
import { usePlan } from './state'

const tiles = useTiles()
const source = liveMapSource(useVehicle(), useNow(), useFrames())
const { plan, pins, selected, adding, replaced, addAt } = usePlan()
const { layer, drawing, clickAt } = useAreas()
const picking = computed(() => (layer.value === 'mission' ? adding.value : drawing.value !== null))
const map = ref<InstanceType<typeof FlightMap> | null>(null)
/** The places the map shows all of: the mission's when it is first shown or replaced. */
const fit = shallowRef<LatLon[]>([])

watch(replaced, () => {
  fit.value = pins.value.map(({ lat, lon }) => ({ lat, lon }))
}, { immediate: true })

// Selecting an item shows it when it is off the map; an edit leaves the map where it is.
watch(selected, id => {
  const pin = pins.value.find(candidate => candidate.id === id)
  if (pin) {
    map.value?.reveal(pin.lat, pin.lon)
  }
})

/**
 * A click on the map in the adding mode: a waypoint there, or what is drawn.
 *
 * @param at the place
 */
function picked(at: LatLon): void {
  if (layer.value === 'mission') {
    addAt(at.lat, at.lon)
  } else {
    clickAt(at, plan.value.defaults.alt)
  }
}

// The mode is for as long as the screen is shown.
onBeforeUnmount(() => {
  adding.value = false
  drawing.value = null
  source.stop()
})
</script>
