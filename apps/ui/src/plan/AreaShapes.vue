<template>
  <svg class="map-svg area-shapes" :width="size.width" :height="size.height" aria-hidden="true">
    <template v-for="(shape, i) in shapes" :key="i">
      <polygon v-if="shape.points !== ''" class="area" :class="shape.kind" :points="shape.points" />
      <circle v-else class="area" :class="shape.kind" :cx="shape.x" :cy="shape.y" :r="shape.r" />
    </template>
    <polygon v-for="(points, i) in pictures" :key="`picture-${i}`" class="survey-picture" :points="points" />
    <polyline v-if="route !== ''" class="survey-preview" data-testid="survey-preview" :points="route" />
    <g v-for="(point, i) in rally" :key="`rally-${i}`" :transform="`translate(${point.x} ${point.y})`" class="rally">
      <circle r="9" /><text y="4" text-anchor="middle">R</text>
    </g>
  </svg>
</template>

<script setup lang="ts">
// The fences, the rally points and the polygon over a map: a picture only.
import { type Fence, offsetPlace } from '@flight-deck/mission'
import type { Point, Size } from '@flight-deck/ui-map'
import { computed } from 'vue'
import { useAreas } from './areas'
import { useHeld } from './held'

const props = defineProps<{
  /** Where a position is on the screen of the map. */
  place: (lat: number, lon: number) => Point
  /** The size of the map. */
  size: Size
  /** Whether those the vehicle holds are drawn, and not those of the Flight Planner. */
  held?: boolean
  /** Whether the polygon of a survey is drawn too. */
  polygon?: boolean
}>()

/** A shape as it is drawn: a polygon's corners, or a circle. */
interface Shape {
  kind: string
  points: string
  x: number
  y: number
  r: number
}

const { areas, preview, footprints } = useAreas()
const { areas: vehicles } = useHeld()
const drawn = computed(() => (props.held ? vehicles.value : areas.value))

/**
 * The corners of a polygon on the screen.
 *
 * @param kind its kind
 * @param corners the corners
 * @returns the shape
 */
function polygonShape(kind: string, corners: readonly { lat: number, lon: number }[]): Shape {
  const points = corners.map(({ lat, lon }) => props.place(lat, lon)).map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`)

  return { kind, points: points.join(' '), x: 0, y: 0, r: 0 }
}

/**
 * A fence on the screen.
 *
 * @param fence the fence
 * @returns the shape
 */
function shapeOf(fence: Fence): Shape {
  if (fence.shape === 'polygon') {
    return polygonShape(fence.kind, fence.points)
  }
  const { lat, lon } = fence.centre
  const centre = props.place(lat, lon)
  const edge = offsetPlace(fence.centre, fence.radius, 90)
  const rim = props.place(edge.lat, edge.lon)

  return { kind: fence.kind, points: '', x: centre.x, y: centre.y, r: Math.hypot(rim.x - centre.x, rim.y - centre.y) }
}

const shapes = computed(() => [
  ...drawn.value.fences.map(shapeOf),
  ...props.polygon ? [polygonShape('survey', areas.value.polygon)] : [],
])
const route = computed(() => (props.polygon ? polygonShape('', preview.value).points : ''))
const pictures = computed(() => (props.polygon ? footprints.value.map(corners => polygonShape('', corners).points) : []))
const rally = computed(() => drawn.value.rally.map(({ lat, lon }) => props.place(lat, lon)))
</script>
