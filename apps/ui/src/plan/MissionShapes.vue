<template>
  <svg class="map-svg" :width="size.width" :height="size.height" aria-hidden="true" data-testid="flight-mission">
    <polyline v-if="pins.length > 1" class="plan-route" :points="line" />
    <g
      v-for="pin in points" :key="pin.id" class="plan-pin still"
      :class="{ selected: pin.number === current }" :transform="pin.at"
    >
      <circle r="11" /><text y="4" text-anchor="middle">{{ pin.number }}</text>
    </g>
  </svg>
</template>

<script setup lang="ts">
// The Flight Planner's mission over Flight Data's map: a picture only, the item the vehicle flies to marked.
import type { Point, Size } from '@flight-deck/ui-map'
import { computed } from 'vue'
import { usePlan } from './state'
import './plan.css'

const props = defineProps<{
  /** Where a position is on the screen of the map. */
  place: (lat: number, lon: number) => Point
  /** The size of the map. */
  size: Size
  /** The number of the item the vehicle flies to. */
  current?: number | undefined
}>()

const { pins } = usePlan()
const places = computed(() => pins.value.map(pin => ({ pin, at: props.place(pin.lat, pin.lon) })))
const line = computed(() => places.value.map(({ at }) => `${at.x.toFixed(1)},${at.y.toFixed(1)}`).join(' '))
const points = computed(() => places.value.map(({ pin, at }) => ({
  id: pin.id, number: pin.number, at: `translate(${at.x.toFixed(1)} ${at.y.toFixed(1)})`,
})))
</script>
