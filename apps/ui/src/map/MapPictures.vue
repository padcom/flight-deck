<template>
  <div class="map-pictures" aria-hidden="true" data-testid="map-pictures">
    <canvas
      v-for="one in drawn" :key="one.key" :ref="element => draw(element as HTMLCanvasElement | null, one.picture)" class="picture"
      :width="one.picture.width" :height="one.picture.height" :style="{ transform: one.transform }"
    />
  </div>
</template>

<script setup lang="ts">
// The user's own pictures of the ground (GeoTIFFs), over the map's tiles and under all else.
import type { GroundPicture } from '@flight-deck/contract'
import type { Point } from '@flight-deck/ui-map'
import { computed } from 'vue'
import { useTools } from '../backend/tools'

const props = defineProps<{
  /** Where a position is on the screen of the map. */
  place: (lat: number, lon: number) => Point
}>()

const { pictures } = useTools().ground
const painted = new WeakMap<HTMLCanvasElement, GroundPicture>()

/**
 * What puts a picture where it is on the screen: by three of its corners.
 *
 * @param picture the picture
 * @returns the CSS transform
 */
function transformOf(picture: GroundPicture): string {
  const [a, b, c] = picture.corners.map(({ lat, lon }) => props.place(lat, lon)) as [Point, Point, Point]
  const { width, height } = picture
  const numbers = [(b.x - a.x) / width, (b.y - a.y) / width, (c.x - a.x) / height, (c.y - a.y) / height, a.x, a.y]

  return `matrix(${numbers.join(', ')})`
}

const drawn = computed(() => pictures.value.map(({ name, picture }, i) => ({
  key: `${i} ${name}`, picture, transform: transformOf(picture),
})))

/**
 * Paints a picture, once.
 *
 * @param canvas where, or null as it goes
 * @param picture the picture
 */
function draw(canvas: HTMLCanvasElement | null, picture: GroundPicture): void {
  if (canvas === null || painted.get(canvas) === picture) {
    return
  }
  painted.set(canvas, picture)
  const image = new ImageData(new Uint8ClampedArray(picture.pixels), picture.width, picture.height)
  canvas.getContext('2d')!.putImageData(image, 0, 0)
}
</script>

<style lang="postcss" scoped>
.map-pictures {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}

.picture {
  position: absolute;
  top: 0;
  left: 0;
  max-width: none;
  transform-origin: 0 0;
}
</style>
