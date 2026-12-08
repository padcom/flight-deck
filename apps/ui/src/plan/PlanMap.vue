<template>
  <div class="plan-map" :class="{ adding: picking }" @pointermove="follow" @pointerleave="pointer = null">
    <ContextMenu :label="t('flight.map')" :items="menu" class="plan-map-menu" @select="choose">
      <FlightMap ref="map" :tiles="tiles" :source="source" :follow-vehicle="false" :fit="fit"
        :pickable="picking" @pick="picked" @contextmenu="press">
        <template #default="{ place, size, view }">
          <MapShown :size="size" :view="view" />
          <MapPictures :place="place" />
          <MapAirports v-if="showAirports" :place="place" :size="size" :view="view" />
          <MapGrid v-if="mapGrid" :place="place" :size="size" :view="view" />
          <MapOverlay :source="source" :place="place" :size="size" :bearing="view.bearing" />
          <MapLayers :place="place" :size="size" />
          <AreaShapes :place="place" :size="size" polygon />
          <PlanOverlay v-show="layer === 'mission'" :place="place" :size="size" :view="view" />
          <RehearsalTrack :place="place" :size="size" />
          <AreaHandles v-if="layer !== 'mission'" :place="place" :size="size" :view="view" />
          <PatternHandles v-if="draft !== null" :place="place" :size="size" :view="view" />
        </template>
      </FlightMap>
    </ContextMenu>
    <MapChooser />
    <CursorReadout :at="pointer" :home="source.home.value" />
    <ElevationPanel v-if="profile" :points="profile" />
    <RehearsalPanel v-if="rehearsal !== null" :rehearsal="rehearsal" />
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
import { useTimestamp } from '@vueuse/core'
import { everySecond } from '../flight/clock'
import { definitionOf } from '@flight-deck/mission'
import { FlightMap, type LatLon, MapOverlay } from '@flight-deck/ui-map'
import MapAirports from '../map/MapAirports.vue'
import MapChooser from '../map/MapChooser.vue'
import MapGrid from '../map/MapGrid.vue'
import MapLayers from '../map/MapLayers.vue'
import MapPictures from '../map/MapPictures.vue'
import MapShown from '../map/MapShown.vue'
import { useTiles } from '../map/tiles'
import { ContextMenu } from '@flight-deck/design'
import { CommandButton, useCommandRunner } from '@flight-deck/ui-commands'
import { useI18n } from 'vue-i18n'
import { usePreferences } from '../preferences'
import { useTools } from '../backend/tools'
import { usePressed } from '../flight/pressed'
import ElevationPanel from './ElevationPanel.vue'
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useFrames } from '../backend/frames'
import { useVehicle } from '../backend/vehicle'
import { liveMapSource } from '../flight/mapSource'
import AreaHandles from './AreaHandles.vue'
import AreaShapes from './AreaShapes.vue'
import PatternHandles from './PatternHandles.vue'
import CursorReadout from './CursorReadout.vue'
import PlanOverlay from './PlanOverlay.vue'
import RehearsalPanel from './RehearsalPanel.vue'
import RehearsalTrack from './RehearsalTrack.vue'
import { useAreas } from './areas'
import { usePatterns } from './patterns'
import { usePlan } from './state'
import { createVerified } from './verify'

const { t } = useI18n()
const run = useCommandRunner()
const { ground: { profile, shown }, rehearsal: { now: rehearsal } } = useTools()
const pressed = usePressed()
/** What can be done where the map is pressed. */
const everywhere = ['map.goTo.ask', 'map.toHome', 'map.measure', 'mission.planHome', 'vehicle.home.ask']
  .map(id => ({ id, label: t(`cmd.${id.replace('.ask', '')}`) }))
// The items the menu adds: waypoint, spline, loiter (for good, turns, time), takeoff, landing, return, jump, point of interest.
const ITEMS = [16, 82, 17, 18, 19, 22, 21, 20, 177, 201].map(command => ({
  id: `add ${command}`, label: t('plan.map.addHere', { command: t(`plan.cmd.${definitionOf(command).id}`) }),
}))
const tiles = useTiles()
const { mapGrid, airports: showAirports } = usePreferences().settings
const live = liveMapSource(useVehicle(), useTimestamp({ scheduler: everySecond }), useFrames())
const state = usePlan()
const { home, plan, pins, selected, adding, replaced, addAt } = state
/** (where home is planned, when no vehicle says) */
const source = { ...live, home: computed(() => live.home.value ?? home.value) }
const { layer, drawing, clickAt } = useAreas()
const { draft, handles, putAt } = usePatterns()
/** Whether the place of a pattern is waited for. */
const placing = computed(() => draft.value?.points.length === 0)
/** The patterns that are made where the map is pressed. */
const PATTERN_ITEMS = ['landing', 'vtolLanding', 'square', 'sector']
  .map(kind => ({ id: `pattern.${kind}`, label: t(`cmd.pattern.${kind}`) }))
const moveHere = computed(() => (
  { id: 'mission.moveHere', label: t('cmd.mission.moveHere'), disabled: plan.value.items.length === 0 }
))
const removal = computed(() => ({ id: 'mission.delete', label: t('cmd.mission.delete'), disabled: selected.value === null }))
const menu = computed(() => (
  layer.value === 'mission' ? [...ITEMS, ...PATTERN_ITEMS, moveHere.value, ...everywhere, removal.value] : everywhere
))
const picking = computed(() => placing.value || (layer.value === 'mission' ? adding.value : drawing.value !== null))
const verified = createVerified({
  state, heights: useTools().ground.heights, home: () => source.home.value ?? pins.value[0],
})
const pointer = shallowRef<LatLon | null>(null)
const map = ref<InstanceType<typeof FlightMap> | null>(null)
/** The places the map shows all of: the mission's when it is first shown or replaced. */
const fit = shallowRef<LatLon[]>([])

watch(replaced, () => {
  fit.value = pins.value.map(({ lat, lon }) => ({ lat, lon }))
}, { immediate: true })

watch(shown, places => {
  fit.value = places
})

// All of a pattern is shown once it has a place, with the point that changes it.
watch(() => (draft.value?.points.length ? draft.value.id : null), id => {
  fit.value = id === null ? fit.value : handles.value.map(({ lat, lon }) => ({ lat, lon }))
})

// Selecting an item shows it when it is off the map; an edit leaves the map where it is.
watch(selected, id => {
  const pin = pins.value.find(candidate => candidate.id === id)
  if (pin) {
    map.value?.reveal(pin.lat, pin.lon)
  }
})

/**
 * Does what is chosen in the menu.
 *
 * @param id a command, or an item to add
 */
function choose(id: string): void {
  const args = id.startsWith('pattern.') ? { here: true } : {}
  void (id.startsWith('add ') ? run('mission.addHere', { command: Number(id.slice(4)) }) : run(id, args))
}

/**
 * Notes where the map is pressed, for its menu.
 *
 * @param event the press
 */
function press(event: MouseEvent): void {
  pressed.value = map.value?.placeUnder(event) ?? null
}

/**
 * Says where the pointer is.
 *
 * @param event the pointer's move
 */
function follow(event: PointerEvent): void {
  pointer.value = map.value?.placeUnder(event) ?? null
}

/**
 * A click on the map in the adding mode: a waypoint there, or what is drawn.
 *
 * @param at the place
 */
function picked(at: LatLon): void {
  if (placing.value) {
    putAt(at)
  } else if (layer.value === 'mission') {
    addAt(at.lat, at.lon)
    void verified.added()
  } else {
    clickAt(at, plan.value.defaults.alt)
  }
}

// The mode is for as long as the screen is shown.
onBeforeUnmount(() => {
  adding.value = false
  drawing.value = null
  live.stop()
})
</script>
