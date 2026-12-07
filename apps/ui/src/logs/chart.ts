// The graphs of a log as uPlot takes them. Pure.
import type { OpenLog } from '@flight-deck/contract'
import type uPlot from 'uplot'
import type { Axis, Graph } from '../backend/logs'
import { colourOf } from './colours'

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
 * The scale of each graph: that of its unit, its own, or the axis chosen for it.
 *
 * @param log the log
 * @param graphs the graphs
 * @param chosen the axes chosen, by the expression
 * @returns the scales
 */
export function scalesOf(
  log: Pick<OpenLog, 'tables'> | null, graphs: readonly Pick<Graph, 'expression'>[],
  chosen: ReadonlyMap<string, Axis> = new Map(),
): string[] {
  return graphs.map(({ expression }) => chosen.get(expression) ?? (unitOf(log, expression) || expression))
}

/**
 * The scales that have an axis, on the left and on the right: those chosen, and the first of the others.
 *
 * @param scales the scale of each graph
 * @returns the two, or fewer
 */
function sidesOf(scales: readonly string[]): { scale: string, side: 1 | 3 }[] {
  const rest = [...new Set(scales)].filter(scale => scale !== 'left' && scale !== 'right')
  const left = scales.includes('left') ? 'left' : rest.shift()
  const right = scales.includes('right') ? 'right' : rest.shift()

  return [{ scale: left, side: 3 as const }, { scale: right, side: 1 as const }]
    .flatMap(({ scale, side }) => (scale === undefined ? [] : [{ scale, side }]))
}

/**
 * The axes: the time's, and those of up to two scales.
 *
 * @param scales the scale of each graph
 * @returns the axes
 */
function axesOf(scales: readonly string[]): uPlot.Axis[] {
  const ink = { stroke: '#9fb0c3', grid: { stroke: '#26303c', width: 1 }, ticks: { stroke: '#26303c' } }

  return [ink, ...sidesOf(scales).map(({ scale, side }, i) => ({
    ...ink, scale, side, size: 64, grid: { ...ink.grid, show: i === 0 }, stroke: colourOf(scales.indexOf(scale)),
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
