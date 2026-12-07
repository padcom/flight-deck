<template>
  <g aria-hidden="true">
    <polyline v-if="line !== ''" class="plan-route" :points="line" />
    <circle v-for="one in loiters" :key="`l${one.id}`" class="plan-loiter" :cx="one.x" :cy="one.y" :r="one.r" />
    <g v-for="jump in jumps" :key="`j${jump.id}`" class="plan-jump" :data-jump="jump.id">
      <path :d="jump.path" /><text :x="jump.x" :y="jump.y" text-anchor="middle">{{ jump.text }}</text>
    </g>
  </g>
</template>

<script setup lang="ts">
// A mission's route over a map: its lines, the curves of its splines, the circles of its loiters and its jumps.
import { type Plan, curveTo, jumpsOf, loitersOf, offsetPlace, splinesOf } from '@flight-deck/mission'
import type { Point } from '@flight-deck/ui-map'
import { computed } from 'vue'
import { useRadius } from './radii'

const props = defineProps<{
  /** The mission. */
  plan: Plan
  /** The items that have a place, in order, and where they are on the screen. */
  pins: readonly { id: number, at: Point }[]
  /** Where a position is on the screen of the map. */
  place: (lat: number, lon: number) => Point
}>()

const usual = useRadius('loiter')
const splines = computed(() => splinesOf(props.plan))
const line = computed(() => {
  const points = props.pins.map(({ at }) => at)
  const curved = (i: number): boolean => splines.value.has(props.pins[i]!.id)

  return points.slice(1).flatMap((_, i) => curveTo(points, i + 1, curved))
    .map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
})
const placed = computed(() => new Map(props.pins.map(({ id, at }) => [id, at])))
const loiters = computed(() => loitersOf(props.plan, usual.value?.metres ?? 0).map(one => {
  const centre = placed.value.get(one.id) ?? props.place(one.lat, one.lon)
  const edge = offsetPlace(one, one.radius, 90)
  const [rim, middle] = [props.place(edge.lat, edge.lon), props.place(one.lat, one.lon)]

  return { id: one.id, ...centre, r: Math.hypot(rim.x - middle.x, rim.y - middle.y) }
}))
const jumps = computed(() => jumpsOf(props.plan).flatMap(jump => {
  const [from, to] = [placed.value.get(jump.from), placed.value.get(jump.to)]
  if (!from || !to) {
    return []
  }
  // (an arc beside the straight line, which may be a leg of the route)
  const bend = { x: (from.x + to.x) / 2 - (to.y - from.y) / 4, y: (from.y + to.y) / 2 + (to.x - from.x) / 4 }

  return [{
    id: jump.id, path: `M${from.x} ${from.y}Q${bend.x} ${bend.y} ${to.x} ${to.y}`, x: bend.x, y: bend.y,
    text: jump.times < 0 ? '∞' : `×${jump.times}`,
  }]
}))
</script>
