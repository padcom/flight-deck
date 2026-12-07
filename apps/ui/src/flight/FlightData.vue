<template>
  <div class="flight-data">
    <DockLayout ref="layout" v-model:layout="dock.layout.value" :panels="panels" :popout-url="POPOUT_URL">
      <template #hud><HudPane :now="now" /></template>
      <template #tabs>
        <Tabs v-model="tab" class="flight-tabs" :label="t('flight.tabs.label')" :tabs="tabs">
          <template #quick><QuickTab /></template>
          <template #actions><ActionsTab /></template>
          <template #preflight><PreFlightTab v-if="tab === 'preflight'" /></template>
          <template #gauges><GaugesTab v-if="tab === 'gauges'" /></template>
          <template #status><StatusTab v-if="tab === 'status'" /></template>
          <template #servo><ServoTab /></template>
          <template #payload><PayloadTab /></template>
          <template #tuning><TuningTab v-if="tab === 'tuning'" /></template>
          <template #messages><MessagesTab /></template>
        </Tabs>
      </template>
      <template #map>
        <section class="map-pane" :aria-label="t('flight.map')">
          <ContextMenu :label="t('flight.map')" :items="menu" class="map-menu" @select="id => run(id)">
            <FlightMap ref="map" :tiles="tiles" :source="source" @contextmenu="press">
              <template #default="{ place, size }">
                <AreaShapes :place="place" :size="size" />
                <MissionShapes :place="place" :size="size" :current="vehicle.state.value.values.wpNumber ?? undefined" />
                <TrafficMarks :place="place" :size="size" />
                <MapOverlay :source="source" :place="place" :size="size" />
              </template>
            </FlightMap>
          </ContextMenu>
        </section>
      </template>
      <template #actions="{ panel, out }">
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
// Flight Data, Mission Planner's arrangement: the HUD at the top left, the tabs (Quick, Actions, Messages) under it, the map on
// the right (the connection bar is the workspace's, over every screen). It fills its place and never scrolls as a page; the
// panels dock (the kit's DockLayout): they are dragged, resized, and put in windows of their own, and the layout is kept.
import { useTimestamp } from '@vueuse/core'
import { everySecond } from './clock'
import { ContextMenu, DockLayout, Tabs } from '@flight-deck/design'
import { CommandButton, useCommandRunner } from '@flight-deck/ui-commands'
import { FlightMap, MapOverlay } from '@flight-deck/ui-map'
import { useTiles } from '../map/tiles'
import { computed, onBeforeUnmount, onMounted, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { useFrames } from '../backend/frames'
import { useVehicle } from '../backend/vehicle'
import AreaShapes from '../plan/AreaShapes.vue'
import MissionShapes from '../plan/MissionShapes.vue'
import ActionsTab from './ActionsTab.vue'
import GaugesTab from './GaugesTab.vue'
import HudPane from './HudPane.vue'
import MessagesTab from './MessagesTab.vue'
import PayloadTab from './PayloadTab.vue'
import PreFlightTab from './PreFlightTab.vue'
import QuickTab from './QuickTab.vue'
import ServoTab from './ServoTab.vue'
import StatusTab from './StatusTab.vue'
import TrafficMarks from './TrafficMarks.vue'
import TuningTab from './TuningTab.vue'
import { flightPanels, useDock } from './dock'
import { liveMapSource } from './mapSource'
import { usePressed } from './pressed'
import { useQuick } from './quick'

/** The empty page a panel's own window opens, next to this one. */
const POPOUT_URL = new URL('popout.html', window.location.href).href

const { t } = useI18n()
const run = useCommandRunner()
const dock = useDock()
const layout = useTemplateRef<InstanceType<typeof DockLayout>>('layout')
const panels = computed(() => flightPanels(panel => t(`flight.panel.${panel}`)))
const vehicle = useVehicle()
const now = useTimestamp({ scheduler: everySecond })
const source = liveMapSource(vehicle, now, useFrames())
const tiles = useTiles()
const { tab } = useQuick()
/** Mission Planner's tabs, in its order. */
const TABS = ['quick', 'actions', 'messages', 'preflight', 'gauges', 'status', 'servo', 'payload', 'tuning']
const tabs = computed(() => TABS.map(id => ({ id, label: t(`flight.tabs.${id}`) })))
const map = useTemplateRef<InstanceType<typeof FlightMap>>('map')
const pressed = usePressed()
/** What can be done where the map is pressed. */
const MENU = ['vehicle.goto.ask', 'vehicle.look.ask', 'vehicle.lookAhead', 'vehicle.home.ask', 'map.measure']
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

.flight-tabs {
  display: flex;
  min-width: 0;
  flex-direction: column;
  height: 100%;
}

.flight-tabs :deep(.tablist) {
  gap: 0;
}

.flight-tabs :deep(.tab) {
  padding: 0 var(--space-2);
}

.flight-tabs :deep([role="tabpanel"]) {
  flex: 1;
  min-height: 0;
  overflow: auto;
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
