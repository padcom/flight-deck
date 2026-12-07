<template>
  <svg class="map-svg" :width="size.width" :height="size.height" data-testid="traffic">
    <g
      v-for="one in marks" :key="one.icao" class="aircraft"
      :transform="`translate(${one.at.x.toFixed(1)} ${one.at.y.toFixed(1)})`"
      role="img" :aria-label="one.label"
    >
      <path d="M0 -12 L3 -3 L12 3 L12 6 L3 3 L2 9 L5 12 L-5 12 L-2 9 L-3 3 L-12 6 L-12 3 L-3 -3 Z"
        :transform="`rotate(${one.heading})`"
      />
      <text y="26" text-anchor="middle">{{ one.label }}</text>
    </g>
  </svg>
</template>

<script setup lang="ts">
// The other aircraft that are heard (ADS-B), over the map.
import type { Point, Size } from '@flight-deck/ui-map'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'

const props = defineProps<{
  /** Where a position is on the screen of the map. */
  place: (lat: number, lon: number) => Point
  /** The size of the map. */
  size: Size
}>()

const { t } = useI18n()
const { traffic } = useTools().link
const marks = computed(() => traffic.value.map(one => ({
  icao: one.icao, heading: one.heading, at: props.place(one.lat, one.lon),
  label: t('flight.aircraft', { name: one.callsign || one.icao.toString(16).toUpperCase(), alt: Math.round(one.alt) }),
})))
</script>

<style lang="postcss" scoped>
.aircraft {
  fill: #ffd166;
  stroke: #000;
}

.aircraft text {
  font-size: var(--font-size-sm);
  paint-order: stroke;
  stroke-width: 3px;
}
</style>
