// How strong each frequency is in a graph (Welch's method: the mean of the spectra of pieces that overlap by half, each faded in
// and out): where a vehicle shakes.
import type { Graph } from './evaluate'

/** A spectrum. */
export interface Spectrum {
  /** The frequencies (Hz). */
  hz: Float64Array
  /** How strong each is (the amplitude of a sine, in the graph's unit). */
  values: Float64Array
}

/** How strong each frequency is, from time to time. */
export interface Spectrogram {
  /** When it begins (s). */
  from: number
  /** When it ends. */
  to: number
  /** The greatest frequency (Hz). */
  most: number
  /** How many times there are. */
  columns: number
  /** How many frequencies there are. */
  rows: number
  /** How strong each is: the frequencies of the first time, from 0 Hz up, then those of the next. */
  values: Float32Array
}

/** A graph in pieces whose spectra are taken. */
interface Pieces {
  /** The size of a piece. */
  size: number
  /** The time between two values. */
  step: number
  /** The pieces, and when each begins. */
  all: { time: number, values: Float64Array }[]
}

/** The longest piece usually taken (a power of two). */
const PIECE = 1024

/** The most times and frequencies of a spectrogram. */
const [COLUMNS, ROWS] = [800, 512]

/** The shortest. */
const LEAST = 32

/** How many times the usual time between two values is a pause. */
const PAUSE = 32

/**
 * The stage of the transform that joins two halves.
 *
 * @param re the real parts
 * @param im the imaginary parts
 * @param size the size of what is joined
 */
function butterflies(re: Float64Array, im: Float64Array, size: number): void {
  const half = size / 2
  for (let k = 0; k < half; k += 1) {
    const [c, s] = [Math.cos(-2 * Math.PI * k / size), Math.sin(-2 * Math.PI * k / size)]
    for (let a = k; a < re.length; a += size) {
      const b = a + half
      const [x, y] = [re[b]! * c - im[b]! * s, re[b]! * s + im[b]! * c]
      re[b] = re[a]! - x
      im[b] = im[a]! - y
      re[a] = re[a]! + x
      im[a] = im[a]! + y
    }
  }
}

/**
 * A number's bits the other way round.
 *
 * @param i the number
 * @param bits how many bits
 * @returns the number they make
 */
function turned(i: number, bits: number): number {
  return Array.from({ length: bits }, (_, bit) => ((i >> bit) & 1) << (bits - 1 - bit)).reduce((sum, bit) => sum | bit, 0)
}

/**
 * The fast Fourier transform, in place.
 *
 * @param re the real parts (a power of two of them)
 * @param im the imaginary parts
 */
export function fft(re: Float64Array, im: Float64Array): void {
  const bits = Math.log2(re.length)
  const [a, b] = [re.slice(), im.slice()]
  re.forEach((_, i) => {
    re[i] = a[turned(i, bits)]!
    im[i] = b[turned(i, bits)]!
  })

  for (let size = 2; size <= re.length; size *= 2) {
    butterflies(re, im, size)
  }
}

/**
 * A graph's values at even times.
 *
 * @param graph the graph
 * @param step the time between two
 * @returns the values
 */
function even(graph: Graph, step: number): Float64Array {
  const { time, values } = graph
  let at = 0

  return Float64Array.from({ length: Math.floor((time.at(-1)! - time[0]!) / step) + 1 }, (_, i) => {
    const t = time[0]! + i * step
    while (at < time.length - 2 && time[at + 1]! <= t) {
      at += 1
    }

    if (time.length < 2) {
      return values[0]!
    }
    const part = (t - time[at]!) / Math.max(1e-9, time[at + 1]! - time[at]!)

    return values[at]! + (values[at + 1]! - values[at]!) * Math.min(1, Math.max(0, part))
  })
}

/**
 * The spectrum of one piece.
 *
 * @param piece the piece
 * @returns the powers
 */
function powers(piece: Float64Array): Float64Array {
  const n = piece.length
  const mean = piece.reduce((sum, value) => sum + value, 0) / n
  const re = piece.map((value, i) => (value - mean) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / n)))
  const im = new Float64Array(n)
  fft(re, im)

  return Float64Array.from({ length: n / 2 }, (_, k) => re[k]! ** 2 + im[k]! ** 2)
}

/**
 * The parts of a graph with no long pause in them (a batch of samples, and the next).
 *
 * @param graph the graph
 * @param step the time between two values
 * @returns the parts
 */
function runsOf(graph: Graph, step: number): Graph[] {
  const { time, values } = graph
  const starts = [0, ...[...time.keys()].filter(i => i > 0 && time[i]! - time[i - 1]! > step * PAUSE)]

  return starts.map((from, i) => ({ time: time.subarray(from, starts[i + 1]), values: values.subarray(from, starts[i + 1]) }))
}

/**
 * The pieces of a run, which overlap by half.
 *
 * @param values the run's values
 * @param size the size of a piece
 * @returns the pieces (none when it is too short)
 */
function piecesOf(values: Float64Array, size: number): Float64Array[] {
  const count = Math.max(0, Math.floor(values.length * 2 / size) - 1)

  return Array.from({ length: count }, (_, i) => values.slice(i * size / 2, (i + 2) * size / 2))
}

/**
 * The time between two values of a graph, mostly.
 *
 * @param time the times
 * @returns it, or undefined when there are too few
 */
function stepOf(time: Float64Array): number | undefined {
  const gaps = time.subarray(1).map((t, i) => t - time[i]!).filter(gap => gap > 0).sort()

  return time.length < LEAST ? undefined : gaps[gaps.length >> 1]
}

/**
 * Fills times no piece begins in with those before them, but not a pause.
 *
 * @param values the values, changed
 * @param counts how many pieces begin in each time
 * @returns the values
 */
function held(values: Float32Array, counts: Uint32Array): Float32Array {
  const rows = values.length / counts.length
  counts.forEach((count, column) => {
    if (count === 0 && column > 0 && counts[column - 1]! > 0) {
      values.copyWithin(column * rows, (column - 1) * rows, column * rows)
    }
  })

  return values
}

/**
 * A graph in pieces.
 *
 * @param graph the graph
 * @param most the longest a piece may be
 * @returns the pieces, or null when the graph is too short
 */
function pieced(graph: Graph, most: number): Pieces | null {
  const step = stepOf(graph.time)
  if (step === undefined) {
    return null
  }
  const runs = runsOf(graph, step).map(run => ({ time: run.time[0]!, values: even(run, step) }))
  const longest = runs.reduce((length, run) => Math.max(length, run.values.length), 0)
  const size = Math.min(most, 2 ** Math.floor(Math.log2(longest)))
  const all = runs.flatMap(run => piecesOf(run.values, size)
    .map((values, i) => ({ time: run.time + i * size * step / 2, values })))

  return size < LEAST ? null : { size, step, all }
}

/**
 * The spectrum of a graph.
 *
 * @param graph the graph
 * @param most the longest piece its spectrum is taken of: a longer one tells nearer frequencies apart, but not when they were
 * @returns the spectrum, or null when the graph is too short
 */
export function spectrumOf(graph: Graph, most = PIECE): Spectrum | null {
  const of = pieced(graph, most)
  if (of === null) {
    return null
  }
  const { size, step, all } = of
  const sum = new Float64Array(size / 2)
  all.forEach(({ values }) => powers(values).forEach((power, k) => {
    sum[k]! += power
  }))

  return {
    hz: sum.map((_, k) => k / (size * step)), values: sum.map(power => Math.sqrt(power / all.length) * 4 / size),
  }
}

/**
 * The spectra of a graph, from time to time.
 *
 * @param graph the graph
 * @param most the longest piece a spectrum is taken of
 * @returns the spectra, or null when the graph is too short
 */
export function spectrogramOf(graph: Graph, most = PIECE): Spectrogram | null {
  const of = pieced(graph, most)
  if (of === null) {
    return null
  }
  const { size, step, all } = of
  const [from, to] = [all[0]!.time, all.at(-1)!.time + size * step]
  const [columns, rows] = [Math.min(COLUMNS, all.length), Math.min(ROWS, size / 2)]
  const [values, counts] = [new Float32Array(columns * rows), new Uint32Array(columns)]
  all.forEach(({ time, values: piece }) => {
    const column = Math.min(columns - 1, Math.floor((time - from) / (to - from) * columns))
    counts[column]! += 1
    powers(piece).forEach((power, k) => {
      const at = column * rows + Math.floor(k * 2 * rows / size)
      values[at] = Math.max(values[at]!, power)
    })
  })

  return { from, to, most: 1 / (2 * step), columns, rows, values: held(values, counts).map(power => Math.sqrt(power) * 4 / size) }
}
