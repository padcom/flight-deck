// The compasses' calibration worked out from a flight: the offsets (and, when the vehicle was turned enough every way, the
// scales) with which what they measured comes closest to a field of the Earth's strength.
import { type Log, columnOf } from './table'

/** A compass's calibration. */
export interface CompassFit {
  /** Which compass, from 1. */
  compass: number
  /** How far its measurements are from the Earth's field as it is calibrated now (gauss, root mean square). */
  before: number
  /** And as it would be. */
  after: number
  /** The share of all directions the field was seen from. */
  covered: number
  /** The parameters, as they would be. */
  params: { name: string, value: number }[]
}

type Vector = [number, number, number]

/** The strength at a measurement, and how it changes. */
interface Slope { size: number, slope: number[] }

/** The offsets (gauss), and the scales. */
interface Fit { offset: Vector, scale: Vector }

/** The most measurements that are looked at. */
const MOST = 3000

/** How often the fit is made better. */
const ROUNDS = 30

/** The share of directions that must be seen for the offsets, and for the scales as well. */
const [ENOUGH, EVERYWHERE] = [0.12, 0.6]

/** How far scales may be from 1, and an offset from 0 (gauss): ArduPilot's own limits. */
const [SCALE, OFFSET] = [0.2, 1.8]

/** What holds the fit where the measurements say nothing. */
const DAMPING = 1e-4

const AXES = [0, 1, 2] as const

const LETTERS = ['X', 'Y', 'Z'] as const

/**
 * A row of equations less some of another.
 *
 * @param row the row
 * @param pivot the other
 * @param column the column that becomes 0
 * @returns the row
 */
function less(row: readonly number[], pivot: readonly number[], column: number): number[] {
  const share = row[column]! / pivot[column]!

  return row.map((value, i) => value - share * pivot[i]!)
}

/**
 * Solves linear equations (of a matrix that is symmetric and positive).
 *
 * @param matrix the matrix
 * @param right the right side
 * @returns the solution
 */
function solve(matrix: readonly (readonly number[])[], right: readonly number[]): number[] {
  let rows = matrix.map((row, i) => [...row, right[i]!])
  for (const column of rows.keys()) {
    const pivot = rows[column]!
    rows = rows.map((row, i) => (i === column ? row : less(row, pivot, column)))
  }

  return rows.map((row, i) => row.at(-1)! / row[i]!)
}

/**
 * A measurement as a fit corrects it.
 *
 * @param at the measurement
 * @param fit the fit
 * @returns the field
 */
const corrected = (at: Vector, fit: Fit): Vector => AXES.map(i => fit.scale[i] * (at[i] + fit.offset[i])) as Vector

/**
 * How far a fit is from a field's strength.
 *
 * @param points the measurements
 * @param strength the strength
 * @param fit the fit
 * @returns the root mean square
 */
function errorOf(points: readonly Vector[], strength: number, fit: Fit): number {
  const sum = points.reduce((total, at) => total + (Math.hypot(...corrected(at, fit)) - strength) ** 2, 0)

  return Math.sqrt(sum / points.length)
}

/**
 * How the strength at a measurement changes with the offsets and the scales.
 *
 * @param at the measurement
 * @param fit the fit
 * @param scales whether the scales are fitted
 * @returns the strength, and how it changes
 */
function slopeOf(at: Vector, fit: Fit, scales: boolean): Slope {
  const field = corrected(at, fit)
  const size = Math.max(1e-6, Math.hypot(...field))
  const offsets = AXES.map(i => fit.scale[i] * field[i] / size)

  return { size, slope: scales ? [...offsets, ...AXES.map(i => field[i] ** 2 / (fit.scale[i] * size))] : offsets }
}

/**
 * The sum of the products of how strengths change with two numbers.
 *
 * @param slopes how they change
 * @param i the one
 * @param j the other
 * @returns the sum
 */
function products(slopes: readonly Slope[], i: number, j: number): number {
  return slopes.reduce((sum, { slope }) => sum + slope[i]! * slope[j]!, 0)
}

/**
 * Makes a fit better (a step of Gauss and Newton's).
 *
 * @param points the measurements
 * @param strength the field's strength
 * @param fit the fit
 * @param scales whether the scales are fitted
 * @returns the fit
 */
function better(points: readonly Vector[], strength: number, fit: Fit, scales: boolean): Fit {
  const size = scales ? 6 : 3
  const numbers = Array.from({ length: size }, (_, i) => i)
  const slopes = points.map(at => slopeOf(at, fit, scales))
  const matrix = numbers.map(i => numbers.map(j => (i === j ? DAMPING * points.length : 0) + products(slopes, i, j)))
  const right = numbers.map(i => slopes.reduce((sum, one) => sum + one.slope[i]! * (strength - one.size), 0))
  const step = solve(matrix, right)

  return {
    offset: AXES.map(i => fit.offset[i] + step[i]!) as Vector, scale: AXES.map(i => fit.scale[i] + (step[i + 3] ?? 0)) as Vector,
  }
}

/** A calibration as it is. */
const AS_IT_IS: Fit = { offset: [0, 0, 0], scale: [1, 1, 1] }

/**
 * Whether a fit can be.
 *
 * @param fit the fit
 * @returns true when it can
 */
function sane(fit: Fit): boolean {
  return fit.offset.every(value => Math.abs(value) < OFFSET) && fit.scale.every(value => Math.abs(value - 1) < SCALE)
}

/**
 * The best fit.
 *
 * @param points the measurements
 * @param strength the field's strength
 * @param scales whether the scales are fitted
 * @returns the fit; null when it cannot be
 */
function best(points: readonly Vector[], strength: number, scales: boolean): Fit | null {
  let fit = AS_IT_IS
  for (let round = 0; round < ROUNDS; round += 1) {
    fit = better(points, strength, fit, scales)
  }

  return sane(fit) ? fit : null
}

/**
 * The share of all directions the field was seen from: of 24 parts of a sphere, as great.
 *
 * @param points the measurements
 * @returns the share
 */
function coveredBy(points: readonly Vector[]): number {
  const parts = new Set(points.map(([x, y, z]) => {
    const [up, around] = [z / Math.hypot(x, y, z), Math.atan2(y, x) / Math.PI]

    return Math.min(3, Math.floor((up + 1) * 2)) * 6 + Math.min(5, Math.floor((around + 1) * 3))
  }))

  return parts.size / 24
}

/**
 * What a compass measured, as it was calibrated, without what its motors' currents were corrected by.
 *
 * @param log the log
 * @param table the compass's table
 * @returns the measurements (gauss)
 */
function measured(log: Log, table: string): Vector[] {
  const values = (name: string): Float64Array => columnOf(log, table, name)?.column.values ?? new Float64Array(0)
  const [fields, motors] = [LETTERS.map(letter => values(`Mag${letter}`)), LETTERS.map(letter => values(`MO${letter}`))]
  const count = fields[0]!.length
  const every = Math.max(1, Math.ceil(count / MOST))
  const rows = Array.from({ length: Math.floor(count / every) }, (_, i) => i * every)

  return rows.map(row => AXES.map(axis => fields[axis]![row]! - Number(motors[axis]![row] ?? 0)) as Vector)
    .filter(at => Math.hypot(...at) > 0)
}

/**
 * The parameters a fit makes.
 *
 * @param params the vehicle's parameters
 * @param compass which compass, from 1
 * @param fit the fit
 * @returns the parameters; none when those it has are not known
 */
function fitted(params: ReadonlyMap<string, number>, compass: number, fit: Fit): CompassFit['params'] {
  const nameOf = (kind: string, axis: number): string => `COMPASS_${kind}${compass === 1 ? '' : compass}_${LETTERS[axis]!}`
  const now = (kind: string, axis: number): number => params.get(nameOf(kind, axis)) ?? Number.NaN
  const [a, b, c] = AXES.map(axis => now('DIA', axis) || 1) as Vector
  const [d, e, f] = AXES.map(axis => now('ODI', axis) || 0) as Vector
  // What corrects is kept by the vehicle as offsets to what is measured, then scaled: the offset here is to what was scaled.
  const square = [[a, d, e], [d, b, f], [e, f, c]]
  const unscaled = solve(square, fit.offset)
  const offsets = AXES.map(axis => ({ name: nameOf('OFS', axis), value: now('OFS', axis) + unscaled[axis]! * 1000 }))
  const scales = AXES.map(axis => ({ name: nameOf('DIA', axis), value: [a, b, c][axis]! * fit.scale[axis] }))
  const all = fit.scale.every(value => value === 1) ? offsets : [...offsets, ...scales]

  return all.map(({ name, value }) => ({ name, value: Number(value.toFixed(3)) })).filter(({ value }) => Number.isFinite(value))
}

/**
 * The fit of measurements: with the scales if they tell them.
 *
 * @param points the measurements
 * @param strength the field's strength
 * @param scalable whether the vehicle has scales that can be set
 * @returns the fit; null when they do not tell it
 */
function fitTo(points: readonly Vector[], strength: number, scalable: boolean): Fit | null {
  const covered = coveredBy(points)
  if (covered < ENOUGH) {
    return null
  }

  return best(points, strength, scalable && covered >= EVERYWHERE) ?? best(points, strength, false)
}

/**
 * The calibration of one compass.
 *
 * @param log the log
 * @param compass which, from 1
 * @param params the vehicle's parameters
 * @param strength the strength of the Earth's field where it flew (gauss)
 * @returns the calibration; none when it cannot be told
 */
function fitOf(log: Log, compass: number, params: ReadonlyMap<string, number>, strength: number): CompassFit[] {
  const [table, which] = [['MAG', ''], ['MAG[1]', '2'], ['MAG[2]', '3']][compass - 1] as [string, string]
  const points = measured(log, table)
  const fit = fitTo(points, strength, LETTERS.every(letter => !params.get(`COMPASS_ODI${which}_${letter}`)))
  const made = fit === null ? [] : fitted(params, compass, fit)
  const error = (of: Fit): number => errorOf(points, strength, of)

  return made.length < 3
    ? []
    : [{ compass, covered: coveredBy(points), before: error(AS_IT_IS), after: error(fit!), params: made }]
}

/**
 * The calibrations of a log's compasses.
 *
 * @param log the log
 * @param params the vehicle's parameters
 * @param strength the strength of the Earth's field where it flew (gauss)
 * @returns the calibrations that can be told
 */
export function compassFits(log: Log, params: ReadonlyMap<string, number>, strength: number): CompassFit[] {
  return strength > 0 ? [1, 2, 3].flatMap(compass => fitOf(log, compass, params, strength)) : []
}
