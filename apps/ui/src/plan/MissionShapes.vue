<template>
  <svg class="map-svg" :width="size.width" :height="size.height" aria-hidden="true" data-testid="flight-mission">
    <RouteShapes :plan="plan" :pins="drawn" :place="place" />
    <g v-for="pin in marks" :key="`m${pin.id}`" class="plan-pin still mark" :transform="pin.at">
      <circle r="11" /><text y="4" text-anchor="middle">{{ pin.number }}</text>
    </g>
    <g
      v-for="pin in points" :key="pin.id" class="plan-pin still"
      :class="{ selected: pin.number === current }" :transform="pin.at"
    >
      <circle r="11" /><text y="4" text-anchor="middle">{{ pin.number }}</text>
    </g>
  </svg>
</template>

<script setup lang="ts">
// The vehicle's mission over Flight Data's map: a picture only, the item the vehicle flies to marked.
import { type Pin, marksOf } from '@flight-deck/mission'
import type { Point, Size } from '@flight-deck/ui-map'
import { computed } from 'vue'
import RouteShapes from './RouteShapes.vue'
import { useHeld } from './held'
import './plan.css'

const props = defineProps<{
  /** Where a position is on the screen of the map. */
  place: (lat: number, lon: number) => Point
  /** The size of the map. */
  size: Size
  /** The number of the item the vehicle flies to. */
  current?: number | undefined
}>()

const { pins, plan } = useHeld()
const drawn = computed(() => pins.value.map(({ id, lat, lon }) => ({ id, at: props.place(lat, lon) })))

/**
 * Pins as they are drawn.
 *
 * @param list the pins
 * @returns their numbers and where they are
 */
function drawnAt(list: readonly Pin[]): { id: number, number: number, at: string }[] {
  return list.map(({ id, number, lat, lon }) => {
    const { x, y } = props.place(lat, lon)

    return { id, number, at: `translate(${x.toFixed(1)} ${y.toFixed(1)})` }
  })
}

const points = computed(() => drawnAt(pins.value))
const marks = computed(() => drawnAt(marksOf(plan.value)))
</script>
