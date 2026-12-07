// The graphs of a log as uPlot takes them. Pure.
import type { OpenLog } from '@flight-deck/contract'
import type uPlot from 'uplot'
import type { Graph } from '../backend/logs'

/** The colours of the graphs, told apart on the dark ground. */
export const COLOURS = ['#4cc9f0', '#f4a261', '#62e3a6', '#f72585', '#ffd166', '#b392f0', '#ff6b6b', '#90be6d']

/**
 * The colour of a graph.
 *
 * @param i which
 * @returns the colour
 */
export const colourOf = (i: number): string => COLOURS[i % COLOURS.length]!

/**
 * The unit of an expression that is one field.
 *
 * @param log the log
 * @param expression the expression
 * @returns the unit ('' when there is none, or it is more than a field)
 */
export function unitOf(log: Pick<OpenLog, 'tables'> | null, expression: string): string {
  const [table, field] = expression.trim().split('.')
  const fields = (log?.tables ?? []).filter(one => [table, `${table}[0]`].includes(one.name)).flatMap(one => one.fields)

  return fields.filter(one => one.name === field).map(one => one.unit)[0] ?? ''
}

/**
 * The scale of each graph: those of one unit share it, and the rest have one each.
 *
 * @param log the log
 * @param graphs the graphs
 * @returns the names of the scales
 */
export function scalesOf(log: Pick<OpenLog, 'tables'> | null, graphs: readonly Pick<Graph, 'expression'>[]): string[] {
  return graphs.map(({ expression }) => unitOf(log, expression) || expression)
}

/**
 * The axes: the first two scales', at the left and the right.
 *
 * @param scales the scale of each graph
 * @returns the axes
 */
function axesOf(scales: readonly string[]): uPlot.Axis[] {
  const ink = { stroke: '#9fb0c3', grid: { stroke: '#26303c', width: 1 }, ticks: { stroke: '#26303c' } }

  return [ink, ...[...new Set(scales)].slice(0, 2).map((scale, i) => ({
    ...ink, scale, side: i === 0 ? 3 as const : 1 as const, size: 64, grid: { ...ink.grid, show: i === 0 },
    stroke: colourOf(scales.indexOf(scale)),
  }))]
}

/**
 * How the graphs are drawn.
 *
 * @param scales the scale of each graph
 * @param graphs the graphs
 * @param range the time shown
 * @returns the options, but its size and what it tells
 */
export function optionsOf(
  scales: readonly string[], graphs: readonly Graph[], range: [number, number],
): Pick<uPlot.Options, 'series' | 'axes' | 'scales' | 'legend' | 'cursor'> {
  return {
    legend: { show: true },
    cursor: { drag: { x: true, y: false, setScale: false } },
    scales: { x: { time: false, range } },
    axes: axesOf(scales),
    series: [{ label: 's' }, ...graphs.map((graph, i) => ({
      label: graph.expression, scale: scales[i]!, stroke: colourOf(i), width: 1.5, spanGaps: true, points: { show: false },
    }))],
  }
}
