<template>
  <svg class="map-svg map-layers" :width="size.width" :height="size.height" aria-hidden="true" data-testid="map-layers">
    <template v-for="(shape, i) in drawn" :key="i">
      <polygon v-if="shape.closed" :class="shape.kind" :points="pointsOf(shape.spots)" />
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
}

/**
 * The shapes of a layer as they are drawn.
 *
 * @param layer the layer
 * @returns the shapes
 */
function drawnOf(layer: MapLayer): Drawn[] {
  const spots = (points: readonly Position[]): Point[] => points.map(({ lat, lon }) => props.place(lat, lon))

  return layer.shapes.map(({ closed, loose, points }) => (
    { closed, loose: loose === true, kind: layer.noFly ? 'no-fly' : 'layer', spots: spots(points) }
  ))
}

const drawn = computed(() => layers.value.flatMap(drawnOf))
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

polyline.no-fly {
  fill: none;
}
</style>
