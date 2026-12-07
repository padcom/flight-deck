<template><div ref="box" class="live-chart" data-testid="live-chart" :data-points="series[0].length" /></template>

<script setup lang="ts">
// Values as they come, drawn by uPlot: each on a scale of its own.
import { useResizeObserver } from '@vueuse/core'
import type uPlot from 'uplot'
import Plot from 'uplot'
import 'uplot/dist/uPlot.min.css'
import { onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue'
import { colourOf } from '../logs/colours'
import type { Series } from './tuning'

const props = defineProps<{
  /** The values. */
  series: Series
  /** What they are called. */
  names: readonly string[]
  /** Whether they have one scale. */
  together?: boolean
}>()

/** The room the legend takes (px). */
const LEGEND = 60

const box = useTemplateRef<HTMLElement>('box')
let plot: uPlot | null = null

/**
 * The size of the graphs.
 *
 * @returns it (px)
 */
function size(): { width: number, height: number } {
  const { clientWidth = 400, clientHeight = 260 } = box.value ?? {}

  return { width: Math.max(160, clientWidth), height: Math.max(100, clientHeight - LEGEND) }
}

/** Draws the values. */
function draw(): void {
  if (plot !== null && props.series.length === props.names.length + 1) {
    plot.setData(props.series as uPlot.AlignedData)
  }
}

onMounted(() => {
  const ink = { stroke: '#9fb0c3', grid: { stroke: '#26303c', width: 1 }, ticks: { stroke: '#26303c' } }
  const scales = props.together ? ['y'] : props.names
  plot = new Plot({
    ...size(), scales: { x: { time: false } },
    axes: [{ ...ink, values: (_, at) => at.map(value => value.toFixed(1)) }, ...scales.slice(0, 2).map((scale, i) => ({
      ...ink, scale, side: i === 0 ? 3 as const : 1 as const, stroke: colourOf(i), size: 60,
    }))],
    series: [{ label: 's' }, ...props.names.map((name, i) => ({
      label: name, scale: props.together ? 'y' : name, stroke: colourOf(i), width: 1.5,
    }))],
  }, [[], ...props.names.map(() => [])], box.value!)
  draw()
})
watch(() => props.series, draw)
useResizeObserver(box, () => plot?.setSize(size()))
onBeforeUnmount(() => plot?.destroy())
</script>

<style lang="postcss" scoped>
.live-chart {
  overflow: hidden;
}
</style>
