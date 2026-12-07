<template>
  <section class="map3d" :aria-label="t('tools.tab.map3d')" data-testid="map3d">
    <p v-if="scene === null" class="note">{{ t('map3d.none') }}</p>
    <p v-else-if="failed" class="note" role="alert">{{ t('map3d.failed') }}</p>
    <canvas v-show="scene !== null && !failed" ref="canvas" tabindex="0" role="img" :aria-label="t('map3d.help')" />
    <span
      v-for="label in labels" :key="label.number" class="label" aria-hidden="true"
      :style="{ left: `${label.x}px`, top: `${label.y}px` }"
    >{{ label.number }}</span>
    <div class="bar">
      <Checkbox v-model="behind">{{ t('map3d.behind') }}</Checkbox>
      <span class="note">{{ t('map3d.help') }}</span>
    </div>
    <p class="credit">{{ credit }}</p>
  </section>
</template>

<script setup lang="ts">
// Mission Planner's 3D map: the ground with the map on it, the vehicle, the way it flew and its mission.
import { Checkbox } from '@flight-deck/design'
import { useElementSize, useRafFn } from '@vueuse/core'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'
import { useTiles } from '../map/tiles'
import { useCamera } from './camera'
import { zoomFor } from './ground'
import { GroundLoader, type Origin } from './loader'
import { Painter, fitCanvas } from './painter'
import { type Label, type Scene, labelsOf, matrixOf, paint } from './scene'
import { useScene } from './useScene'

const { t } = useI18n()
const { ground } = useTools()
const tiles = useTiles()
const scene = useScene()
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const size = useElementSize(canvas)
const camera = useCamera(canvas)
const behind = ref(false)
const failed = ref(false)
const labels = shallowRef<Label[]>([])
const credit = computed(() => tiles.info.value?.sources.find(({ id }) => id === tiles.source.value)?.attribution)
/** Where the vehicle's nose points, and how the camera looks: round to there, if that is wanted. */
const nose = computed(() => scene.value?.vehicle?.yaw ?? 0)
const looking = computed(() => ({ ...camera.value, heading: camera.value.heading + (behind.value ? nose.value : 0) }))
let painter: Painter | null = null
const loader = shallowRef<GroundLoader | null>(null)

/** Brings the ground that is looked at. */
function look(): void {
  if (scene.value !== null) {
    void loader.value?.look(scene.value.target, zoomFor(camera.value.distance))
  }
}

/**
 * Draws a scene.
 *
 * @param on what draws
 * @param shown the scene
 * @param origin the middle of the ground
 */
function drawScene(on: Painter, shown: Scene, origin: Origin): void {
  const [width, height] = [size.width.value, size.height.value]
  if (width * height === 0) {
    return
  }
  fitCanvas(canvas.value!, width, height)
  const drawing = { origin, matrix: matrixOf(shown, origin, looking.value, width / height), distance: camera.value.distance }
  paint(on, shown, drawing)
  labels.value = labelsOf(shown, drawing, { width, height })
}

/** Draws. */
function draw(): void {
  if (painter !== null && scene.value !== null && loader.value!.origin !== null) {
    drawScene(painter, scene.value, loader.value!.origin)
  }
}

/** Begins to draw. */
function begin(): void {
  const gl = canvas.value?.getContext('webgl2', { antialias: true })
  failed.value = !gl

  if (!gl) {
    return
  }
  painter = new Painter(gl)
  loader.value = new GroundLoader({
    painter, tiles, heights: places => ground.heights(places), decode: bytes => createImageBitmap(bytes),
  })
  look()
}

watch([() => scene.value?.target, () => camera.value.distance], look)
useRafFn(draw)
onMounted(begin)
onBeforeUnmount(() => painter?.close())
</script>

<style lang="postcss" scoped>
.map3d {
  position: relative;
  height: 100%;
  min-height: 300px;
  overflow: hidden;
}

canvas {
  display: block;
  width: 100%;
  height: 100%;
  cursor: grab;
  touch-action: none;
}

.note {
  color: var(--color-text-muted);
}

.map3d > .note {
  padding: var(--space-4);
}

.bar,
.credit {
  position: absolute;
  padding: var(--space-1) var(--space-2);
  background: rgb(0 0 0 / 60%);
}

.bar {
  top: var(--space-2);
  left: var(--space-2);
  display: flex;
  gap: var(--space-4);
  align-items: center;
}

.credit {
  right: 0;
  bottom: 0;
  margin: 0;
  font-size: 11px;
}

.label {
  position: absolute;
  padding: 0 5px;
  color: #000;
  pointer-events: none;
  background: #33d9ff;
  border-radius: 8px;
  transform: translate(-50%, -50%);
}
</style>
