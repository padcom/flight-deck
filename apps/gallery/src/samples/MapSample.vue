<template>
  <section class="map-sample">
    <h3>{{ t('samples.map.title') }}</h3>
    <div class="row">
      <SegmentedControl v-model="tileSource" :label="t('samples.map.tiles')" :options="tileOptions" />
      <Toggle v-model="tilesOn">{{ t('samples.map.enabled') }}</Toggle>
    </div>
    <p class="muted">{{ t('samples.map.note') }}</p>
    <div class="map-frame">
      <FlightMap :tiles="tiles" :source="flight">
        <template #default="{ place, size }">
          <MapOverlay :source="flight" :place="place" :size="size" />
        </template>
      </FlightMap>
    </div>
  </section>
</template>

<script setup lang="ts">
// The map of @flight-deck/ui-map with a vehicle flying a circle round home (a demo MapSource), its trail and home. The tiles are
// drawn in the page by default (no network: the gallery looks the same every time); OpenStreetMap's are the stand-in service
// that asks the tile server from the page (the app's backend will serve them).
import { SegmentedControl, Toggle } from '@flight-deck/design'
import { FlightMap, MapOverlay, type MapTiles, httpTiles } from '@flight-deck/ui-map'
import { computed, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import './samples.css'
import { demoFlight, drawnTiles } from './demoFlight'

const { t } = useI18n()

const flight = demoFlight()
const drawn = drawnTiles()
const { enabled: tilesOn } = drawn
const osm = httpTiles()
const tileSource = ref<'drawn' | 'osm'>('drawn')
const tileOptions = computed(() => [
  { value: 'drawn' as const, label: t('samples.map.drawn') },
  { value: 'osm' as const, label: t('samples.map.osm') },
])
const tiles = computed<MapTiles>(() => (tileSource.value === 'osm' ? osm : drawn))

onBeforeUnmount(() => flight.stop())
</script>
