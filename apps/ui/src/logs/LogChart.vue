<template>
  <div ref="box" class="log-chart" data-testid="log-chart" :data-graphs="graphs.length" :data-marks="marks.length" />
</template>

<script setup lang="ts">
// The graphs of a log over time, drawn by uPlot. A drag across them shows that stretch of time; a double click shows all.
import { useEventListener, useResizeObserver } from '@vueuse/core'
import type { OpenLog } from '@flight-deck/contract'
import type uPlot from 'uplot'
import Plot from 'uplot'
import 'uplot/dist/uPlot.min.css'
import { onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue'
import type { Axis, Graph, Stretch } from '../backend/logs'
import { optionsOf, scalesOf } from './chart'
import { marker } from './marks'
import type { Mark } from './notes'

const props = defineProps<{
  /** The log. */
  log: OpenLog
  /** Its graphs. */
  graphs: readonly Graph[]
  /** The time shown, or null for all of it. */
  shown: Stretch | null
  /** What is marked on them. */
  marks: readonly Mark[]
  /** The axes chosen for graphs. */
  axes: ReadonlyMap<string, Axis>
  /** The time to point at. */
  time: number | null
}>()

const emit = defineEmits<{
  /** The user wants a stretch of time, or all of it. */
  show: [stretch: Stretch | null]
  /** The pointer is at a time, or left. */
  point: [time: number | null]
}>()

/** The room the legend takes under the graphs (px). */
const LEGEND = 60

/** The fewest pixels a drag goes over for it to be one. */
const LEAST = 5

const box = useTemplateRef<HTMLElement>('box')
let plot: uPlot | null = null

/**
 * The size of the graphs.
 *
 * @returns it (px)
 */
function size(): { width: number, height: number } {
  const { clientWidth = 600, clientHeight = 300 } = box.value ?? {}

  return { width: Math.max(200, clientWidth), height: Math.max(120, clientHeight - LEGEND) }
}

/**
 * Tells the stretch that was dragged over.
 *
 * @param of the graphs
 */
function dragged(of: uPlot): void {
  const { left, width } = of.select
  if (width > LEAST) {
    emit('show', { from: of.posToVal(left, 'x'), to: of.posToVal(left + width, 'x') })
  }
}

/**
 * Tells where the pointer is.
 *
 * @param of the graphs
 */
function pointed(of: uPlot): void {
  const { left = -1 } = of.cursor
  emit('point', left < 0 ? null : of.posToVal(left, 'x'))
}

/**
 * The graphs, drawn in a place.
 *
 * @param into the place
 * @returns them
 */
function drawn(into: HTMLElement): uPlot {
  const { from, to } = props.shown ?? { from: 0, to: props.log.seconds }
  const data = Plot.join(props.graphs.map(graph => [graph.time, graph.values] as uPlot.AlignedData))

  return new Plot({
    ...optionsOf(scalesOf(props.log, props.graphs, props.axes), props.graphs, [from, to]), ...size(),
    hooks: { setSelect: [dragged], setCursor: [pointed], draw: [marker(props.marks)] },
  }, data, into)
}

/** Draws the graphs anew. */
function draw(): void {
  plot?.destroy()
  plot = null

  if (box.value !== null && props.graphs.length > 0) {
    plot = drawn(box.value)
  }
}

watch(() => [props.graphs, props.shown, props.log, props.marks, props.axes], draw)
watch(() => props.time, time => {
  if (plot !== null && time !== null) {
    plot.setCursor({ left: plot.valToPos(time, 'x'), top: 1 }, false)
  }
})

onMounted(draw)
useEventListener(box, 'dblclick', () => emit('show', null))

useResizeObserver(box, () => plot?.setSize(size()))
onBeforeUnmount(() => plot?.destroy())
</script>

<style lang="postcss" scoped>
.log-chart {
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}
</style>
