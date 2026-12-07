<template>
  <svg class="map-svg airports" :width="size.width" :height="size.height" aria-hidden="true" data-testid="map-airports">
    <g v-for="one in marks" :key="one.key" :transform="`translate(${one.at.x.toFixed(1)} ${one.at.y.toFixed(1)})`">
      <circle r="8" /><path d="M0 -5V5M-4 1L0 -2L4 1" /><text v-if="named" y="20" text-anchor="middle">{{ one.name }}</text>
    </g>
  </svg>
</template>

<script setup lang="ts">
// The airports over a map: a picture only.
import type { Airport } from '@flight-deck/contract'
import { type Point, type Size, type View, placeAt } from '@flight-deck/ui-map'
import { watchDebounced } from '@vueuse/core'
import { computed, shallowRef } from 'vue'
import { useTools } from '../backend/tools'

const props = defineProps<{
  /** Where a position is on the screen of the map. */
  place: (lat: number, lon: number) => Point
  /** The size of the map. */
  size: Size
  /** What the map shows. */
  view: View
}>()

/** The zooms from which they are shown, and have their names. */
const [LEAST, NAMED] = [7, 10]

/** How long the map must be left alone before they are asked for (ms), and how long at most while it follows a vehicle. */
const [SETTLED_MS, LATEST_MS] = [400, 3000]

const { airports } = useTools().ground
const found = shallowRef<readonly Airport[]>([])
const named = computed(() => props.view.zoom >= NAMED)
const marks = computed(() => found.value.map(({ name, lat, lon }, i) => (
  { key: `${name}${i}`, name, at: props.place(lat, lon) }
)))

/** Asks for those of the map. */
async function ask(): Promise<void> {
  const { width, height } = props.size
  const corners = [[0, 0], [width, 0], [0, height], [width, height]].map(([x, y]) => (
    placeAt(props.view, props.size, { x: x!, y: y! })
  ))
  const [lats, lons] = [corners.map(({ lat }) => lat), corners.map(({ lon }) => lon)]
  found.value = props.view.zoom < LEAST
    ? []
    : await airports({ south: Math.min(...lats), north: Math.max(...lats), west: Math.min(...lons), east: Math.max(...lons) })
}

watchDebounced([() => props.view, () => props.size], ask, {
  deep: true, immediate: true, debounce: SETTLED_MS, maxWait: LATEST_MS,
})
</script>

<style lang="postcss" scoped>
.airports {
  circle {
    fill: #5f3dc4;
    stroke: #fff;
    stroke-width: 1.5;
  }

  path {
    fill: none;
    stroke: #fff;
    stroke-width: 1.5;
  }

  text {
    font-size: 11px;
    fill: #fff;
    paint-order: stroke;
    stroke: #000;
    stroke-width: 3;
  }
}
</style>
