<template>
  <svg class="map-svg grid" :width="size.width" :height="size.height" aria-hidden="true" data-testid="map-grid">
    <g v-for="line in lines" :key="line.key">
      <line :x1="line.a.x" :y1="line.a.y" :x2="line.b.x" :y2="line.b.y" />
      <text :x="line.label.x" :y="line.label.y">{{ line.text }}</text>
    </g>
  </svg>
</template>

<script setup lang="ts">
// The lines of the coordinates over a map: a picture only.
import { type Point, type Size, type View, placeAt } from '@flight-deck/ui-map'
import { computed } from 'vue'
import { linesBetween, stepFor } from './grid'

const props = defineProps<{
  /** Where a position is on the screen of the map. */
  place: (lat: number, lon: number) => Point
  /** The size of the map. */
  size: Size
  /** What the map shows. */
  view: View
}>()

/** A line. */
interface Line {
  key: string
  text: string
  a: Point
  b: Point
  label: Point
}

/**
 * A line, with its label where it comes in on the screen.
 *
 * @param text what it says
 * @param a one end
 * @param b the other
 * @returns the line
 */
function lineOf(text: string, a: Point, b: Point): Line {
  const { width, height } = props.size
  const parts = Array.from({ length: 41 }, (_, i) => ({ x: a.x + (b.x - a.x) * i / 40, y: a.y + (b.y - a.y) * i / 40 }))
  const label = parts.find(({ x, y }) => x >= 4 && y >= 14 && x < width - 70 && y < height - 4) ?? a

  return { key: `${text}${a.x === b.x}${a.y}`, text, a, b, label }
}

const lines = computed(() => {
  const { width, height } = props.size
  const corners = [[0, 0], [width, 0], [0, height], [width, height]].map(([x, y]) => (
    placeAt(props.view, props.size, { x: x!, y: y! })
  ))
  const [lats, lons] = [corners.map(({ lat }) => lat), corners.map(({ lon }) => lon)]
  const [south, north, west, east] = [Math.min(...lats), Math.max(...lats), Math.min(...lons), Math.max(...lons)]
  const step = stepFor(Math.max(east - west, north - south))

  return [
    ...linesBetween(south, north, step).map(lat => lineOf(lat, props.place(Number(lat), west), props.place(Number(lat), east))),
    ...linesBetween(west, east, step).map(lon => lineOf(lon, props.place(north, Number(lon)), props.place(south, Number(lon)))),
  ]
})
</script>

<style lang="postcss" scoped>
.grid {
  line {
    stroke: #000;
    stroke-opacity: 0.45;
    stroke-width: 1;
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
