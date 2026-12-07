<template>
  <canvas ref="canvas" class="spectrogram" role="img" :aria-label="label" data-testid="log-spectrogram" />
</template>

<script setup lang="ts">
// A spectrogram, drawn pixel by pixel and stretched to the room there is.
import { onMounted, useTemplateRef, watch } from 'vue'
import { pixelsOf } from './heat'

const props = defineProps<{
  /** The spectrogram. */
  of: { columns: number, rows: number, values: Float32Array }
  /** Whether its colours are of decibels. */
  decibels: boolean
  /** What it is of. */
  label: string
}>()

const canvas = useTemplateRef<HTMLCanvasElement>('canvas')

/** Draws it. */
function draw(): void {
  const { columns, rows } = props.of
  const context = canvas.value?.getContext('2d') ?? null

  if (context !== null) {
    Object.assign(canvas.value!, { width: columns, height: rows })
    context.putImageData(new ImageData(pixelsOf(props.of, props.decibels), columns, rows), 0, 0)
  }
}

onMounted(draw)
watch(() => [props.of, props.decibels], draw)
</script>

<style lang="postcss" scoped>
.spectrogram {
  width: 100%;
  height: 260px;
  background: var(--color-surface);
}
</style>
