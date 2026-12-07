<template>
  <div class="flight-data">
    <DockLayout ref="layout" v-model:layout="dock.layout.value" :panels="panels" :popout-url="POPOUT_URL">
      <template #hud><HudPane :now="now" /></template>
      <template #tabs>
        <Tabs v-model="tab" class="flight-tabs" :label="t('flight.tabs.label')" :tabs="tabs">
          <template #quick><QuickTab /></template>
          <template #actions><ActionsTab /></template>
          <template #messages><MessagesTab /></template>
        </Tabs>
      </template>
      <template #map>
        <section class="map-pane" :aria-label="t('flight.map')">
          <FlightMap :tiles="tiles" :source="source">
            <template #default="{ place, size }">
              <AreaShapes :place="place" :size="size" />
              <MissionShapes :place="place" :size="size" :current="vehicle.state.value.values.wpNumber ?? undefined" />
              <MapOverlay :source="source" :place="place" :size="size" />
            </template>
          </FlightMap>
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
import { DockLayout, Tabs } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { FlightMap, MapOverlay, httpTiles } from '@flight-deck/ui-map'
import { computed, onBeforeUnmount, onMounted, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { useFrames } from '../backend/frames'
import { useVehicle } from '../backend/vehicle'
import AreaShapes from '../plan/AreaShapes.vue'
import MissionShapes from '../plan/MissionShapes.vue'
import ActionsTab from './ActionsTab.vue'
import HudPane from './HudPane.vue'
import MessagesTab from './MessagesTab.vue'
import QuickTab from './QuickTab.vue'
import { useNow } from './clock'
import { flightPanels, useDock } from './dock'
import { liveMapSource } from './mapSource'
import { useQuick } from './quick'

/** The empty page a panel's own window opens, next to this one. */
const POPOUT_URL = new URL('popout.html', window.location.href).href

const { t } = useI18n()
const dock = useDock()
const layout = useTemplateRef<InstanceType<typeof DockLayout>>('layout')
const panels = computed(() => flightPanels(panel => t(`flight.panel.${panel}`)))
const vehicle = useVehicle()
const now = useNow(1000)
const source = liveMapSource(vehicle, now, useFrames())
const tiles = httpTiles()
const { tab } = useQuick()
const tabs = computed(() => [
  { id: 'quick', label: t('flight.tabs.quick') },
  { id: 'actions', label: t('flight.tabs.actions') },
  { id: 'messages', label: t('flight.tabs.messages') },
])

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
  flex-direction: column;
  height: 100%;
}

.flight-tabs :deep([role="tabpanel"]) {
  flex: 1;
  min-height: 0;
  overflow: auto;
}

.map-pane {
  position: relative;
  height: 100%;
  min-height: 240px;
}
</style>
