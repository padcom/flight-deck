<template>
  <svg class="map-svg map-layers" :width="size.width" :height="size.height" aria-hidden="true" data-testid="map-layers">
    <template v-for="(shape, i) in drawn" :key="i">
      <template v-if="shape.closed">
        <polygon :class="shape.kind" :points="pointsOf(shape.spots)" />
        <text v-if="shape.label" class="name" text-anchor="middle" :x="shape.label.x" :y="shape.label.y">{{ shape.name }}</text>
      </template>
      <template v-else-if="shape.loose">
        <circle v-for="(spot, n) in shape.spots" :key="n" :class="shape.kind" r="5" :cx="spot.x" :cy="spot.y" />
      </template>
      <polyline v-else :class="shape.kind" :points="pointsOf(shape.spots)" />
    </template>
  </svg>
</template>

<script setup lang="ts">
// The user's layers over a map: a picture only.
import type { Position } from '@flight-deck/mission'
import type { Point, Size } from '@flight-deck/ui-map'
import { computed } from 'vue'
import { type MapLayer, useLayers } from './layers'

const props = defineProps<{
  /** Where a position is on the screen of the map. */
  place: (lat: number, lon: number) => Point
  /** The size of the map. */
  size: Size
}>()

const layers = useLayers()

/** A shape as it is drawn. */
interface Drawn {
  closed: boolean
  loose: boolean
  kind: string
  spots: Point[]
  name: string
  /** Where its name is, when there is room for it. */
  label: Point | null
}

/**
 * The box round points.
 *
 * @param spots the points
 * @returns its corners
 */
function boxOf(spots: readonly Point[]): { from: Point, to: Point } {
  const [x, y] = [spots.map(spot => spot.x), spots.map(spot => spot.y)]

  return { from: { x: Math.min(...x), y: Math.min(...y) }, to: { x: Math.max(...x), y: Math.max(...y) } }
}

/**
 * Where the name of a shape is.
 *
 * @param name the name
 * @param spots the shape
 * @returns the middle of what is seen of it, or null when the name has no room
 */
function labelOf(name: string, spots: readonly Point[]): Point | null {
  const { from, to } = boxOf(spots)
  const [left, right] = [Math.max(0, from.x), Math.min(props.size.width, to.x)]
  const [top, bottom] = [Math.max(0, from.y), Math.min(props.size.height, to.y)]
  const room = [name !== '', right - left > name.length * 7, bottom - top > 16].every(Boolean)

  return room ? { x: (left + right) / 2, y: (top + bottom) / 2 } : null
}

/**
 * What a layer is drawn as.
 *
 * @param layer the layer
 * @returns the class
 */
function kindOf(layer: MapLayer): string {
  return layer.airspace ? 'airspace' : layer.noFly ? 'no-fly' : 'layer'
}

/**
 * Whether any of a shape can be seen.
 *
 * @param shape the shape
 * @returns true when it can
 */
function isSeen(shape: Drawn): boolean {
  const { from, to } = boxOf(shape.spots)

  return [to.x >= 0, to.y >= 0, from.x <= props.size.width, from.y <= props.size.height].every(Boolean)
}

/**
 * The shapes of a layer as they are drawn.
 *
 * @param layer the layer
 * @returns the shapes
 */
function drawnOf(layer: MapLayer): Drawn[] {
  const spots = (points: readonly Position[]): Point[] => points.map(({ lat, lon }) => props.place(lat, lon))

  return layer.shapes.map(({ closed, loose, points, name = '' }) => {
    const on = spots(points)

    return { closed, loose: loose === true, kind: kindOf(layer), spots: on, name, label: labelOf(name, on) }
  })
}

const drawn = computed(() => layers.value.flatMap(drawnOf).filter(isSeen))
const pointsOf = (spots: readonly Point[]): string => spots.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
</script>

<style lang="postcss" scoped>
.layer {
  fill: none;
  stroke: #ffb703;
  stroke-width: 2;
}

circle.layer {
  fill: #ffb703;
}

.no-fly {
  fill: rgb(220 38 38 / 25%);
  stroke: #dc2626;
  stroke-width: 2;
}

/* (an airspace may be as large as the map: what is under it is still to be seen) */
.airspace {
  fill: rgb(147 51 234 / 8%);
  stroke: #9333ea;
  stroke-width: 2;
}

.name {
  font-size: 12px;
  font-weight: 600;
  fill: #6b21a8;
  stroke: #fff;
  stroke-width: 3;
  paint-order: stroke;
}

polyline.no-fly {
  fill: none;
}
</style>
