// What a log shows of its rangefinders, as Methodic Configurator's log analysis has it (1745b9a5): those that were set up but
// not found, those that gave no reading while the vehicle was armed, and those that read wrong on the ground.
import { type Found, type Span, armedTimes, firstArming, valuesOf, within } from './armed'
import { paramsOf, typeOf } from './story'
import type { Log } from './table'

/** The numbers of the rangefinders, as their parameters have them. */
const LABELS = [...'123456789A']

/** RFND's Stat: what RangeFinder::prearm_healthy() refuses to arm with, and a good reading. */
const [NOT_CONNECTED, NO_DATA, GOOD] = [0, 1, 4]

/** The types (NRA24_CAN, HEXSOON_RADAR) that send nothing while nothing moves: no data is no fault of theirs. */
const QUIET_TYPES = new Set([39, 44])

/** The orientation of one that faces down. */
const DOWN = 25

/** How far (m) the reading on the ground may be from the ground clearance: a millimetre more is too much. */
const CLEARANCE = 0.101

/** The MAV_TYPE multirotors' logs are read as. */
const COPTER = 2

/** Three columns. */
type Three = [Float64Array, Float64Array, Float64Array]

/** A rangefinder of a log. */
interface Rangefinder {
  /** Its number, as its parameters have it. */
  label: string
  /** When each reading was (µs). */
  times: Float64Array
  /** How each reading was. */
  states: Float64Array
  /** Metres. */
  distances: Float64Array
  /** The way it faced. */
  orientation: number | undefined
}

/**
 * The middle one of values.
 *
 * @param values the values
 * @returns it; NaN when there are none
 */
function middle(values: Float64Array): number {
  const sorted = values.toSorted()
  const half = sorted.length / 2

  return (sorted[Math.ceil(half) - 1]! + sorted[Math.floor(half)]!) / 2
}

/**
 * The rangefinder of a table.
 *
 * @param log the log
 * @param table the table
 * @param label the rangefinder's number
 * @returns it, or none when it has no readings
 */
function rangefinderOf(log: Log, table: string, label: string): Rangefinder[] {
  const [times, states, distances] = ['TimeUS', 'Stat', 'Dist'].map(name => valuesOf(log, table, name)) as Three
  const orientation = valuesOf(log, table, 'Orient').at(-1) ?? paramsOf(log).get(`RNGFND${label}_ORIENT`)

  return states.length === 0 ? [] : [{ label, times, states, distances, orientation }]
}

/**
 * The rangefinders that have readings.
 *
 * @param log the log
 * @returns them
 */
function rangefindersOf(log: Log): Rangefinder[] {
  return log.tables.has('RFND')
    ? rangefinderOf(log, 'RFND', LABELS[0]!)
    : LABELS.flatMap((label, i) => rangefinderOf(log, `RFND[${i}]`, label))
}

/**
 * Whether a multicopter logged its control tuning: it logs the rangefinders together with it.
 *
 * @param log the log
 * @returns true when it did
 */
const tuningLogged = (log: Log): boolean => typeOf(log) === COPTER && valuesOf(log, 'CTUN', 'TimeUS').length > 0

/**
 * How many rangefinders were set up, but not found by the vehicle: it logs nothing of them. Whether it logs rangefinders at
 * all is known when it logged another, and of a multicopter that logged its control tuning.
 *
 * @param log the log
 * @returns how many
 */
function missing(log: Log): Found | null {
  const params = paramsOf(log)
  const wanted = LABELS.filter(label => Boolean(params.get(`RNGFND${label}_TYPE`)))
  const found = rangefindersOf(log).map(({ label }) => label)

  return wanted.length > 0 && (found.length > 0 || tuningLogged(log))
    ? { value: wanted.filter(label => !found.includes(label)).length, warning: 1, bad: Infinity }
    : null
}

/**
 * The usual time between readings, so that gaps in the log do not count.
 *
 * @param times when each reading was (µs)
 * @returns seconds
 */
const spacing = (times: Float64Array): number => (middle(times.slice(1).map((time, i) => time - times[i]!)) || 0) / 1e6

/**
 * How long a rangefinder gave no reading while the vehicle was armed.
 *
 * @param one the rangefinder
 * @param type its type
 * @param armed when the vehicle was armed
 * @returns seconds
 */
function silence(one: Rangefinder, type: number, armed: readonly Span[]): number {
  const faults = QUIET_TYPES.has(type) ? [NOT_CONNECTED] : [NOT_CONNECTED, NO_DATA]

  return one.states.filter((state, i) => faults.includes(state) && within(armed, one.times[i]!)).length * spacing(one.times)
}

/**
 * The longest a rangefinder gave no reading while the vehicle was armed.
 *
 * @param log the log
 * @returns seconds
 */
function silent(log: Log): Found | null {
  const [armed, params] = [armedTimes(log), paramsOf(log)]
  const flown = rangefindersOf(log).filter(({ times }) => times.some(time => within(armed, time)))
  const value = Math.max(...flown.map(one => silence(one, Number(params.get(`RNGFND${one.label}_TYPE`)), armed)))

  return flown.length === 0 ? null : { value, warning: Number.MIN_VALUE, bad: Infinity }
}

/**
 * What a rangefinder should read on the ground.
 *
 * @param params the parameters
 * @param label the rangefinder's number
 * @returns metres; NaN when there is no such parameter
 */
function clearanceOf(params: ReadonlyMap<string, number>, label: string): number {
  // (in metres since ArduPilot 4.7; centimetres before)
  return params.get(`RNGFND${label}_GNDCLR`) ?? Number(params.get(`RNGFND${label}_GNDCLEAR`)) / 100
}

/**
 * How far a rangefinder that faces down read, before the first arming, from what it should on the ground.
 *
 * @param one the rangefinder
 * @param clearance what it should read (m)
 * @param until when the vehicle was first armed (µs)
 * @returns metres; NaN when it can't be known
 */
function offGround(one: Rangefinder, clearance: number, until: number): number {
  const read = one.distances.filter((_, i) => one.states[i] === GOOD && one.times[i]! < until)

  return one.orientation === DOWN ? Math.round(Math.abs(middle(read) - clearance) * 1000) / 1000 : Number.NaN
}

/**
 * The most a rangefinder that faces down read, before the first arming, from what it should on the ground. (Not after a
 * flight: the vehicle may have landed anywhere.)
 *
 * @param log the log
 * @returns metres
 */
function ground(log: Log): Found | null {
  const [until, params] = [firstArming(log), paramsOf(log)]
  const off = rangefindersOf(log).map(one => offGround(one, clearanceOf(params, one.label), until))
    .filter(value => !Number.isNaN(value))

  return off.length === 0 ? null : { value: Math.max(...off), warning: CLEARANCE, bad: Infinity }
}

/** What is looked at. */
export const RANGEFINDER_LOOKS = { rangefinderMissing: missing, rangefinderSilent: silent, rangefinderGround: ground }
