// Calculates an expression over a log: a value for each message of the first field's table, the other tables' values being the
// last before it. And fewer points of a graph, for drawing.
import { ExpressionError, type Node } from './expression'
import { type Triple, compassYaw, toBody, toEarth } from './rotate'
import { type Column, type Log, type LogTable, columnOf } from './table'

/** A graph: values over time. */
export interface Graph {
  /** When each value was (s). */
  time: Float64Array
  /** The values. */
  values: Float64Array
}

/** Functions of numbers that are given to the expressions besides their own: how many arguments each takes, and it. */
export type MoreFunctions = Readonly<Record<string, readonly [count: number, run: (...args: number[]) => number]>>

/** A function of numbers. */
type Plain = (...args: number[]) => number

/** A function of whole series: the arguments, and the times. */
type Whole = (args: readonly Float64Array[], time: Float64Array) => Float64Array

const degrees = 180 / Math.PI

/** The metres of a degree of latitude. */
const DEGREE_M = 111_195

/**
 * A function of a vector and an attitude, along an axis.
 *
 * @param turn turns the vector
 * @param axis the axis
 * @returns the function, of six numbers
 */
function turned(turn: typeof toBody, axis: 0 | 1 | 2): [number, Plain] {
  return [6, (...args) => turn(args.slice(0, 3) as Triple, args.slice(3) as Triple)[axis]]
}

/**
 * The distance of two places.
 *
 * @param lat1 the latitude of the one
 * @param lon1 its longitude
 * @param lat2 the latitude of the other
 * @param lon2 its longitude
 * @returns metres
 */
function between(lat1: number, lon1: number, lat2: number, lon2: number): number {
  return Math.hypot(lat2 - lat1, (lon2 - lon1) * Math.cos(lat1 / degrees)) * DEGREE_M
}

/** The functions of numbers, and how many each takes (0: one or more). */
const PLAIN: Readonly<Record<string, [count: number, run: Plain]>> = {
  'neg': [1, a => -a!],
  '+': [2, (a, b) => a! + b!],
  '-': [2, (a, b) => a! - b!],
  '*': [2, (a, b) => a! * b!],
  '/': [2, (a, b) => a! / b!],
  '%': [2, (a, b) => a! % b!],
  '^': [2, (a, b) => a! ** b!],
  '==': [2, (a, b) => Number(a === b)],
  '!=': [2, (a, b) => Number(a !== b)],
  '<': [2, (a, b) => Number(a! < b!)],
  '>': [2, (a, b) => Number(a! > b!)],
  '<=': [2, (a, b) => Number(a! <= b!)],
  '>=': [2, (a, b) => Number(a! >= b!)],
  'sin': [1, Math.sin],
  'cos': [1, Math.cos],
  'tan': [1, Math.tan],
  'asin': [1, Math.asin],
  'acos': [1, Math.acos],
  'atan': [1, Math.atan],
  'atan2': [2, Math.atan2],
  'sqrt': [1, Math.sqrt],
  'abs': [1, Math.abs],
  'exp': [1, Math.exp],
  'log': [1, Math.log],
  'log10': [1, Math.log10],
  'floor': [1, Math.floor],
  'ceil': [1, Math.ceil],
  'round': [1, Math.round],
  'sign': [1, Math.sign],
  'min': [0, Math.min],
  'max': [0, Math.max],
  'hypot': [0, Math.hypot],
  'degrees': [1, a => a! * degrees],
  'radians': [1, a => a! / degrees],
  'wrap180': [1, a => ((a! + 180) % 360 + 360) % 360 - 180],
  'wrap360': [1, a => (a! % 360 + 360) % 360],
  'if': [3, (condition, yes, no) => (condition === 0 ? no! : yes!)],
  'bit': [2, (a, n) => Math.floor(a! / 2 ** n!) % 2],
  'pow': [2, (a, b) => a! ** b!],
  'trunc': [1, Math.trunc],
  'bitand': [2, (a, b) => Number(BigInt.asUintN(32, BigInt(Math.trunc(a!) || 0)) & BigInt(Math.trunc(b!) || 0))],
  'and': [2, (a, b) => Number(a !== 0 && b !== 0)],
  'or': [2, (a, b) => Number(a !== 0 || b !== 0)],
  'not': [1, a => Number(a === 0)],
  'nan': [1, a => Number(Number.isNaN(a))],
  'between': [4, between as Plain],
  'bodyX': turned(toBody, 0),
  'bodyY': turned(toBody, 1),
  'bodyZ': turned(toBody, 2),
  'earthX': turned(toEarth, 0),
  'earthY': turned(toEarth, 1),
  'earthZ': turned(toEarth, 2),
  'compassYaw': [5, (...args) => compassYaw(args.slice(0, 3) as Triple, args[3]!, args[4]!)],
  'kmh': [1, a => a! * 3.6],
  'knots': [1, a => a! * 3600 / 1852],
  'feet': [1, a => a! / 0.3048],
  'mph': [1, a => a! * 3600 / 1609.344],
}

/**
 * The change from one value to the next.
 *
 * @param values the values
 * @returns the changes (the first is 0)
 */
function changes(values: Float64Array): Float64Array {
  return values.map((value, i) => (i === 0 ? 0 : value - values[i - 1]!))
}

/**
 * Each value with all those before it.
 *
 * @param values the values
 * @returns the sums
 */
function sums(values: Float64Array): Float64Array {
  let sum = 0

  return values.map(value => {
    sum += value

    return sum
  })
}

/**
 * Values smoothed.
 *
 * @param values the values
 * @param share how much of each new value is taken
 * @returns the smoothed values
 */
function smoothed(values: Float64Array, share: number): Float64Array {
  let [last] = values

  return values.map(value => {
    last = last! + (value - last!) * share

    return last
  })
}

/**
 * The middle of values.
 *
 * @param values the values, put in order
 * @returns it
 */
function medianOf(values: Float64Array): number {
  return values.sort()[values.length >> 1]!
}

/** The functions of whole series, and how many arguments each takes. */
const WHOLE: Readonly<Record<string, [count: number, run: Whole]>> = {
  delta: [1, ([a]) => changes(a!)],
  rate: [1, ([a], time) => {
    const steps = changes(time)

    return changes(a!).map((change, i) => (steps[i]! > 0 ? change / steps[i]! : 0))
  }],
  integral: [1, ([a], time) => {
    const steps = changes(time)

    return sums(a!.map((value, i) => value * steps[i]!))
  }],
  smooth: [2, ([a, share]) => smoothed(a!, Math.min(1, Math.max(0, share![0] ?? 1)))],
  average: [1, ([a]) => a!.map(() => a!.reduce((sum, value) => sum + value, 0) / a!.length)],
  // the distance (m) of a latitude and a longitude from the first that is a place
  distance: [2, ([lat, lon]) => {
    const first = lat!.findIndex((value, i) => value !== 0 && lon![i] !== 0 && value + lon![i]! > -Infinity)

    return lat!.map((value, i) => (i < first ? Number.NaN : between(lat![first]!, lon![first]!, value, lon![i]!)))
  }],
  // how fast an angle changes (degrees a second), also past north
  turnrate: [1, ([a], time) => {
    const steps = changes(time)

    return changes(a!).map((turn, i) => (steps[i]! > 0 ? ((turn + 540) % 360 - 180) / steps[i]! : 0))
  }],
  // the middle of nine values in a row: without the spikes
  median: [1, ([a]) => a!.map((_, i) => medianOf(a!.slice(Math.max(0, i - 4), i + 5)))],
  least: [1, ([a]) => a!.map(() => a!.reduce((low, value) => (value < low ? value : low), Infinity))],
  greatest: [1, ([a]) => a!.map(() => a!.reduce((high, value) => (value > high ? value : high), -Infinity))],
  time: [0, (_, time) => time.slice()],
}

/**
 * A function of numbers, as one of whole series.
 *
 * @param run the function
 * @returns it
 */
function eachOf(run: Plain): Whole {
  return (args, time) => time.map((_, i) => run(...args.map(arg => arg[i]!)))
}

/**
 * Functions of numbers, as functions of whole series.
 *
 * @param functions the functions
 * @returns them
 */
function wholesOf(functions: MoreFunctions): typeof WHOLE {
  return Object.fromEntries(Object.entries(functions).map(([name, [count, run]]) => [name, [count, eachOf(run)]] as const))
}

/** All the functions, as functions of whole series. */
const WHOLES: typeof WHOLE = { ...WHOLE, ...wholesOf(PLAIN) }

/**
 * The field an expression mentions first.
 *
 * @param node the expression
 * @returns the field, or null when it mentions none
 */
function firstField(node: Node): Extract<Node, { kind: 'field' }> | null {
  if (node.kind === 'call') {
    return node.args.map(firstField).find(field => field !== null) ?? null
  }

  return node.kind === 'field' ? node : null
}

/**
 * A column of an expression's field.
 *
 * @param log the log
 * @param field the field
 * @returns the column and its table; throws when the log has none
 */
function found(log: Pick<Log, 'tables'>, field: Extract<Node, { kind: 'field' }>): { table: LogTable, column: Column } {
  const at = columnOf(log, field.table, field.field)
  if (at === null || at.column.texts !== undefined) {
    throw new ExpressionError('field', `${field.table}.${field.field}`)
  }

  return at
}

/**
 * The last value before each of some times.
 *
 * @param from the values
 * @param time the times
 * @returns a value for each time (NaN before the first)
 */
function held(from: Graph, time: Float64Array): Float64Array {
  let at = -1

  return time.map(now => {
    while (at + 1 < from.time.length && from.time[at + 1]! <= now) {
      at += 1
    }

    return from.values[at] ?? Number.NaN
  })
}

/**
 * A function of a table, by its name.
 *
 * @param functions the table
 * @param name the name
 * @returns the function, if there is one
 */
function own<T>(functions: Readonly<Record<string, T>>, name: string): T | undefined {
  return Object.hasOwn(functions, name) ? functions[name] : undefined
}

/**
 * Whether a function has as many arguments as it takes.
 *
 * @param node the function and its arguments
 * @param count how many it takes (0: one or more, but `time`, which takes none)
 * @returns true when it has
 */
function fits(node: Extract<Node, { kind: 'call' }>, count: number): boolean {
  if (node.name === 'time') {
    return node.args.length === 0
  }

  return count === 0 ? node.args.length > 0 : node.args.length === count
}

/** Calculates over the times of a table. */
class Calculator {
  /**
   * A calculator.
   *
   * @param log the log
   * @param base the table
   * @param functions the functions
   */
  constructor(
    private readonly log: Pick<Log, 'tables'>, private readonly base: LogTable, private readonly functions: typeof WHOLE,
  ) {}

  /**
   * The values of an expression.
   *
   * @param node the expression
   * @returns a value for each time
   */
  values(node: Node): Float64Array {
    if (node.kind === 'number') {
      return new Float64Array(this.base.time.length).fill(node.value)
    }

    return node.kind === 'field' ? this.field(node) : this.call(node)
  }

  /**
   * The values of a field.
   *
   * @param node the field
   * @returns a value for each time
   */
  private field(node: Extract<Node, { kind: 'field' }>): Float64Array {
    const { table, column } = found(this.log, node)

    return table === this.base ? column.values : held({ time: table.time, values: column.values }, this.base.time)
  }

  /**
   * The values of a function.
   *
   * @param node the function and its arguments
   * @returns a value for each time
   */
  private call(node: Extract<Node, { kind: 'call' }>): Float64Array {
    const of = own(this.functions, node.name)
    if (of === undefined || !fits(node, of[0])) {
      throw new ExpressionError('function', node.name)
    }

    return of[1](node.args.map(arg => this.values(arg)), this.base.time)
  }
}

/**
 * Calculates an expression over a log.
 *
 * @param log the log
 * @param node the expression
 * @param more functions besides its own
 * @returns the graph; throws an ExpressionError when the log has not what it needs
 */
export function evaluate(log: Pick<Log, 'tables'>, node: Node, more: MoreFunctions = {}): Graph {
  const first = firstField(node)
  if (first === null) {
    throw new ExpressionError('noField', '')
  }
  const { table } = found(log, first)

  return { time: table.time, values: new Calculator(log, table, { ...WHOLES, ...wholesOf(more) }).values(node) }
}

/**
 * The first place of times that is at or after one.
 *
 * @param time the times, in order
 * @param at the time
 * @returns the place
 */
function placeOf(time: Float64Array, at: number): number {
  let [low, high] = [0, time.length]
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    const after = time[middle]! >= at
    low = after ? low : middle + 1
    high = after ? middle : high
  }

  return low
}

/**
 * Whether a value is less than the least so far (which may be none: NaN).
 *
 * @param least the least so far
 * @param value the value
 * @returns true when it is
 */
const beats = (least: number, value: number): boolean => value < least || Number.isNaN(least)

/**
 * The places of the least and the greatest value of a part of a graph, in order.
 *
 * @param values the values
 * @param from where the part begins
 * @param to where it ends
 * @returns the places (one when they are the same)
 */
function extremes(values: Float64Array, from: number, to: number): number[] {
  let [low, high] = [from, from]
  for (let i = from; i < to; i++) {
    low = beats(values[low]!, values[i]!) ? i : low
    high = beats(-values[high]!, -values[i]!) ? i : high
  }

  return [...new Set([Math.min(low, high), Math.max(low, high)])]
}

/**
 * Part of a graph with fewer points: the least and the greatest of each stretch, so that no peak is lost.
 *
 * @param graph the graph
 * @param range the part
 * @param range.from where it begins (s)
 * @param range.to where it ends (s)
 * @param most about how many points there may be
 * @returns the part (one point more at each end, so that its line goes on past them)
 */
export function reduced(graph: Graph, range: { from: number, to: number }, most: number): Graph {
  const from = Math.max(0, placeOf(graph.time, range.from) - 1)
  const to = Math.min(graph.time.length, placeOf(graph.time, range.to) + 1)
  if (to - from <= most) {
    return { time: graph.time.slice(from, to), values: graph.values.slice(from, to) }
  }
  const size = (to - from) / (most / 2)
  const places = Array.from({ length: Math.floor(most / 2) }, (_, i) => extremes(
    graph.values, Math.floor(from + i * size), Math.min(to, Math.floor(from + (i + 1) * size)),
  )).flat()

  return { time: Float64Array.from(places, i => graph.time[i]!), values: Float64Array.from(places, i => graph.values[i]!) }
}
