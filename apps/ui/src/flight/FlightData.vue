<template>
  <div class="flight-data">
    <DockLayout ref="layout" v-model:layout="dock.layout.value" :panels="panels" :popout-url="POPOUT_URL">
      <template #hud><HudPane :now="now" /></template>
      <template #quick><QuickTab /></template>
      <template #actions><ActionsTab /></template>
      <template #preflight="{ visible }"><PreFlightTab v-if="visible" /></template>
      <template #gauges="{ visible }"><GaugesTab v-if="visible" /></template>
      <template #status="{ visible }"><StatusTab v-if="visible" /></template>
      <template #servo><ServoTab /></template>
      <template #payload><PayloadTab /></template>
      <template #tuning="{ visible }"><TuningTab v-if="visible" /></template>
      <template #transponder="{ visible }"><TransponderTab v-if="visible" /></template>
      <template #messages><MessagesTab /></template>
      <template #arming="{ visible }"><ArmingTab v-if="visible" /></template>
      <template #map>
        <section class="map-pane" :aria-label="t('flight.map')">
          <ContextMenu :label="t('flight.map')" :items="menu" class="map-menu" @select="id => run(id)">
            <FlightMap ref="map" :tiles="tiles" :source="source" :fit="fit" @contextmenu="press">
              <template #default="{ place, size, view }">
                <MapPictures :place="place" />
                <MapAirports v-if="showAirports" :place="place" :size="size" :view="view" />
                <MapGrid v-if="mapGrid" :place="place" :size="size" :view="view" />
                <MapLayers :place="place" :size="size" />
                <AreaShapes held :place="place" :size="size" />
                <MissionShapes :place="place" :size="size" :current="vehicle.state.value.values.wpNumber ?? undefined" />
                <FlightMarks :place="place" :size="size" :bearing="view.bearing" :range="rangeCircle" :home="source.home.value" />
                <TrafficMarks :place="place" :size="size" :bearing="view.bearing" />
                <MapOverlay :source="source" :place="place" :size="size" :bearing="view.bearing" />
              </template>
            </FlightMap>
          </ContextMenu>
          <MapChooser class="top" />
          <MapReadout />
          <MapLegend :range="rangeCircle" :home="source.home.value" />
          <MissionProgress />
        </section>
      </template>
      <template #tab="{ panel }">
        <CommandButton command="view.close" :args="{ panel }" look="plain" icon-only icon-position="left" />
      </template>
      <template #bar="{ panel, out }">
        <CommandButton v-if="panel === 'actions'" command="actions.configure" look="plain" icon-only icon-position="left" />
        <CommandButton
          :command="out ? 'view.dock' : 'view.popOut'"
          :args="{ panel }"
          look="plain"
          icon-only
          icon-position="left"
        />
      </template>
    </DockLayout>
  </div>
</template>

<script setup lang="ts">
// Flight Data: by default the HUD at the top left, Quick, Messages and Actions under it, the map on
// the right (the connection bar is the workspace's, over every screen). It fills its place and never scrolls as a page; the
// panels dock (the kit's DockLayout): they are dragged, resized, closed, and put in windows of their own, and the layout is kept.
import { useTimestamp } from '@vueuse/core'
import { everySecond } from './clock'
import { ContextMenu, DockLayout } from '@flight-deck/design'
import { CommandButton, useCommandRunner } from '@flight-deck/ui-commands'
import { FlightMap, type LatLon, MapOverlay } from '@flight-deck/ui-map'
import MapAirports from '../map/MapAirports.vue'
import MapChooser from '../map/MapChooser.vue'
import MapGrid from '../map/MapGrid.vue'
import MapLayers from '../map/MapLayers.vue'
import MapPictures from '../map/MapPictures.vue'
import { useTiles } from '../map/tiles'
import { computed, onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useFrames } from '../backend/frames'
import { useTools } from '../backend/tools'
import { useVehicle } from '../backend/vehicle'
import AreaShapes from '../plan/AreaShapes.vue'
import MissionShapes from '../plan/MissionShapes.vue'
import ActionsTab from './ActionsTab.vue'
import ArmingTab from './ArmingTab.vue'
import GaugesTab from './GaugesTab.vue'
import FlightMarks from './FlightMarks.vue'
import HudPane from './HudPane.vue'
import MapLegend from './MapLegend.vue'
import MapReadout from './MapReadout.vue'
import MissionProgress from './MissionProgress.vue'
import MessagesTab from './MessagesTab.vue'
import PayloadTab from './PayloadTab.vue'
import PreFlightTab from './PreFlightTab.vue'
import QuickTab from './QuickTab.vue'
import ServoTab from './ServoTab.vue'
import TransponderTab from './TransponderTab.vue'
import StatusTab from './StatusTab.vue'
import TrafficMarks from './TrafficMarks.vue'
import TuningTab from './TuningTab.vue'
import { flightPanels, useDock } from './dock'
import { liveMapSource } from './mapSource'
import { usePreferences } from '../preferences'
import { usePressed } from './pressed'
import { useCleared } from './track'

/** The empty page a panel's own window opens, next to this one. */
const POPOUT_URL = new URL('popout.html', window.location.href).href

const { t } = useI18n()
const run = useCommandRunner()
const dock = useDock()
const layout = useTemplateRef<InstanceType<typeof DockLayout>>('layout')
const panels = computed(() => flightPanels(panel => t(`flight.panel.${panel}`)))
const vehicle = useVehicle()
const now = useTimestamp({ scheduler: everySecond })
const live = liveMapSource(vehicle, now, useFrames(), useCleared())
const { trackLength, rangeCircle, mapGrid, airports: showAirports } = usePreferences().settings
const source = { ...live, trail: computed(() => live.trail.value.slice(-trackLength.value)) }
const tiles = useTiles()
const map = useTemplateRef<InstanceType<typeof FlightMap>>('map')
const pressed = usePressed()
const { shown } = useTools().ground
/** The places the map was taken to while it is here. */
const fit = shallowRef<LatLon[]>([])
watch(shown, places => {
  fit.value = places
})
/** What can be done where the map is pressed. */
const MENU = [
  'vehicle.takeoff.ask',
  'vehicle.goto.ask',
  'vehicle.look.ask',
  'vehicle.lookAhead',
  'vehicle.picture',
  'vehicle.homeThere',
  'tracker.here',
  'vehicle.origin',
  'point.add.ask',
  'point.remove.ask',
  'map.goTo.ask',
  'map.toMission',
  'map.measure',
  'map.clearTrack',
]
const menu = computed(() => MENU.map(id => ({
  id, label: t(`cmd.${id.replace('.ask', '')}`),
})))

/**
 * Notes where the map is pressed, for its menu.
 *
 * @param event the press
 */
function press(event: MouseEvent): void {
  pressed.value = map.value?.placeUnder(event) ?? null
}

onMounted(() => {
  dock.handle.value = layout.value
})

onBeforeUnmount(() => {
  dock.handle.value = null
  source.stop()
})
</script>

<style lang="postcss" scoped>
.flight-data {
  height: 100%;
  overflow: hidden;
}

.map-menu,
.map-menu :deep(.map) {
  height: 100%;
}

.map-pane {
  position: relative;
  height: 100%;
  min-height: 240px;
}
</style>
