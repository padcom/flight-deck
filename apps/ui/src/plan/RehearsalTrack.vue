<template>
  <svg v-if="line !== ''" class="map-svg rehearsal-track" :width="size.width" :height="size.height" aria-hidden="true">
    <polyline :points="line" data-testid="rehearsal-track" />
    <circle v-for="(at, i) in marks" :key="i" :cx="at.x" :cy="at.y" r="7" />
    <path v-if="vehicle" :transform="`translate(${vehicle.x} ${vehicle.y})`" d="M0 -8L8 0L0 8L-8 0z" />
  </svg>
</template>

<script setup lang="ts">
// Where the simulated vehicle flew in the rehearsal, over the Flight Planner's map; and where something was wrong.
import type { Point, Size } from '@flight-deck/ui-map'
import { computed } from 'vue'
import { useTools } from '../backend/tools'

const props = defineProps<{
  /** Where a position is on the screen of the map. */
  place: (lat: number, lon: number) => Point
  /** The size of the map. */
  size: Size
}>()

const { now, findings, running } = useTools().rehearsal
const spots = computed(() => (now.value?.points ?? []).map(({ lat, lon }) => props.place(lat, lon)))
const line = computed(() => spots.value.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' '))
const vehicle = computed(() => (running() ? spots.value.at(-1) : undefined))
const marks = computed(() => (now.value === null ? [] : findings.value ?? [])
  .flatMap(({ level, at }) => (level === 'note' || at === null ? [] : [props.place(at.lat, at.lon)])))
</script>

<style lang="postcss" scoped>
.rehearsal-track {
  pointer-events: none;

  polyline {
    fill: none;
    stroke: #ffd60a;
    stroke-width: 2;
  }

  circle {
    fill: none;
    stroke: var(--color-error, #ff6b6b);
    stroke-width: 3;
  }

  path {
    fill: #ffd60a;
    stroke: #000;
  }
}
</style>
