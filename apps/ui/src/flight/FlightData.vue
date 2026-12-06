<template>
  <div class="flight-data">
    <ConnectionBar :info="info" />
    <SplitPane v-model="across" class="flight-split" :label="t('flight.resizeMap')" :min="25" :max="60">
      <template #first>
        <SplitPane v-model="down" class="flight-split" direction="column" :label="t('flight.resizeHud')" :min="25" :max="75">
          <template #first>
            <HudPane :now="now" />
          </template>
          <template #second>
            <Tabs v-model="tab" class="flight-tabs" :label="t('flight.tabs.label')" :tabs="tabs">
              <template #quick><QuickTab /></template>
              <template #actions><ActionsTab /></template>
              <template #messages><MessagesTab /></template>
            </Tabs>
          </template>
        </SplitPane>
      </template>
      <template #second>
        <section class="map-pane" :aria-label="t('flight.map')">
          <FlightMap :tiles="tiles" :source="source">
            <template #default="{ place, size }">
              <MapOverlay :source="source" :place="place" :size="size" />
            </template>
          </FlightMap>
        </section>
      </template>
    </SplitPane>
  </div>
</template>

<script setup lang="ts">
// Flight Data, Mission Planner's arrangement: the HUD at the top left, the tabs (Quick, Actions, Messages) under it, the map on
// the right, the connection bar across the top. It fills the window and never scrolls as a page; the panes are resizable
// (the kit's SplitPane, by pointer or keys) and scroll on their own.
import type { AppInfo } from '@flight-deck/contract'
import { SplitPane, Tabs } from '@flight-deck/design'
import { FlightMap, MapOverlay, httpTiles } from '@flight-deck/ui-map'
import { computed, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useVehicle } from '../backend/vehicle'
import ActionsTab from './ActionsTab.vue'
import ConnectionBar from './ConnectionBar.vue'
import HudPane from './HudPane.vue'
import MessagesTab from './MessagesTab.vue'
import QuickTab from './QuickTab.vue'
import { useNow } from './clock'
import { liveMapSource } from './mapSource'

defineProps<{
  /** The backend's own words about itself. */
  info: AppInfo
}>()

const { t } = useI18n()
const vehicle = useVehicle()
const now = useNow(1000)
const source = liveMapSource(vehicle, now)
const tiles = httpTiles()
const across = ref(40)
const down = ref(50)
const tab = ref('quick')
const tabs = computed(() => [
  { id: 'quick', label: t('flight.tabs.quick') },
  { id: 'actions', label: t('flight.tabs.actions') },
  { id: 'messages', label: t('flight.tabs.messages') },
])

onBeforeUnmount(() => source.stop())
</script>

<style lang="postcss" scoped>
.flight-data {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  height: 100vh;
  overflow: hidden;
}

.flight-split {
  height: 100%;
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
