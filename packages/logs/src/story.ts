// What happened in a log: the modes flown, what the vehicle said, its parameters, and where it flew.
import { modeName } from '@flight-deck/vehicle/modes'
import { type Column, type Log, type LogTable, columnOf } from './table'

/** Something at a time. */
export interface Stamped {
  /** When (s). */
  time: number
  /** What. */
  text: string
}

/** An error or an event the vehicle noted. */
export interface Note {
  /** When (s). */
  time: number
  /** The subsystem an error is of; null for an event. */
  subsystem: number | null
  /** Which error or event. */
  code: number
}

/** A place flown over. */
export interface Place {
  /** When (s). */
  time: number
  /** Degrees. */
  lat: number
  /** Degrees. */
  lon: number
  /** Metres above home. */
  alt: number
}

/** A vehicle's MAV_TYPE, by the name its firmware says. */
const TYPES: readonly [RegExp, number][] = [[/ArduPlane/iu, 1], [/Rover/iu, 10], [/ArduSub/iu, 12], [/Copter/iu, 2]]

/** A quadrotor's MAV_TYPE. */
const COPTER = 2

/**
 * The columns of a table, or null when one is missing.
 *
 * @param log the log
 * @param table the table
 * @param names the columns
 * @returns the table and its columns
 */
function columnsOf(log: Log, table: string, names: readonly string[]): { table: LogTable, columns: Column[] } | null {
  const found = names.map(name => columnOf(log, table, name))

  return found.some(one => one === null) ? null : { table: found[0]!.table, columns: found.map(one => one!.column) }
}

/**
 * The texts of a column, with their times.
 *
 * @param log the log
 * @param table its table
 * @param name its name
 * @returns the texts
 */
function stamped(log: Log, table: string, name: string): Stamped[] {
  const found = columnOf(log, table, name)

  return (found?.column.texts ?? []).map((text, i) => ({ time: found!.table.time[i]!, text }))
}

/**
 * What the vehicle said.
 *
 * @param log the log
 * @returns the messages
 */
export function textsOf(log: Log): Stamped[] {
  return log.kind === 'tlog' ? stamped(log, 'STATUSTEXT', 'text') : stamped(log, 'MSG', 'Message')
}

/**
 * Those that differ from the one before.
 *
 * @param all all
 * @returns the changes
 */
function changesOf(all: readonly Stamped[]): Stamped[] {
  return all.filter((one, i) => i === 0 || one.text !== all[i - 1]!.text)
}

/**
 * The vehicle's MAV_TYPE, as the firmware's name says it.
 *
 * @param log the log
 * @returns the type
 */
export function typeOf(log: Log): number {
  const said = textsOf(log).map(one => one.text).join(' ')

  return TYPES.find(([name]) => name.test(said))?.[1] ?? COPTER
}

/** Where the modes are said, by the kind of log. */
const MODES: Readonly<Record<Log['kind'], [table: string, columns: string[]]>> = {
  tlog: ['HEARTBEAT', ['custom_mode', 'type']], dataflash: ['MODE', ['ModeNum']],
}

/**
 * The modes flown.
 *
 * @param log the log
 * @returns each mode, and when it began
 */
export function modesOf(log: Log): Stamped[] {
  const found = columnsOf(log, ...MODES[log.kind])
  if (found === null) {
    return []
  }
  const type = typeOf(log)
  const [mode, types] = found.columns as [Column, Column?]

  const kinds = types?.values ?? mode.values.map(() => type)

  return changesOf(Array.from(mode.values, (value, i) => ({ time: found.table.time[i]!, text: modeName(kinds[i]!, value) })))
}

/**
 * The vehicle's parameters, as they were last.
 *
 * @param log the log
 * @returns each parameter's value, by name
 */
export function paramsOf(log: Log): Map<string, number> {
  const found = log.kind === 'tlog'
    ? columnsOf(log, 'PARAM_VALUE', ['param_id', 'param_value'])
    : columnsOf(log, 'PARM', ['Name', 'Value'])
  const all = (found?.columns[0]!.texts ?? []).map((name, i) => [name, found!.columns[1]!.values[i]!] as const)

  return new Map([...new Map(all)].sort(([a], [b]) => (a < b ? -1 : 1)))
}

/**
 * The errors and events the vehicle noted.
 *
 * @param log the log
 * @returns them: an error with its subsystem, an event with none
 */
export function notesOf(log: Log): Note[] {
  const rows = (table: string, names: string[]): { time: number, values: number[] }[] => {
    const found = columnsOf(log, table, names)

    return found === null
      ? []
      : Array.from(found.table.time, (time, i) => ({ time, values: found.columns.map(column => column.values[i]!) }))
  }

  return [
    ...rows('ERR', ['Subsys', 'ECode']).map(({ time, values }) => ({ time, subsystem: values[0]!, code: values[1]! })),
    ...rows('EV', ['Id']).map(({ time, values }) => ({ time, subsystem: null, code: values[0]! })),
  ]
}

/** Where a place is said, the best first: the table, its columns, and what each is multiplied by. */
const PLACES: readonly [table: string, columns: string[], factors: [number, number, number]][] = [
  ['POS', ['Lat', 'Lng', 'RelHomeAlt'], [1, 1, 1]],
  ['GPS', ['Lat', 'Lng', 'Alt'], [1, 1, 1]],
  ['GLOBAL_POSITION_INT', ['lat', 'lon', 'relative_alt'], [1e-7, 1e-7, 1e-3]],
]

/** Where else a place is said. */
const OTHERS: typeof PLACES = [
  ['AHR2', ['Lat', 'Lng', 'Alt'], [1, 1, 1]],
  ['SIM', ['Lat', 'Lng', 'Alt'], [1, 1, 1]],
  ['GPS_RAW_INT', ['lat', 'lon', 'alt'], [1e-7, 1e-7, 1e-3]],
  ['GPS2_RAW', ['lat', 'lon', 'alt'], [1e-7, 1e-7, 1e-3]],
  ['AHRS2', ['lat', 'lng', 'altitude'], [1e-7, 1e-7, 1]],
  ['SIMSTATE', ['lat', 'lng', 'lat'], [1e-7, 1e-7, 0]],
]

/**
 * The places a table says.
 *
 * @param log the log
 * @param of the table, its columns, and what each is multiplied by
 * @param most about how many places there may be
 * @returns the places (none when it has not that table)
 */
function placesOf(log: Log, of: typeof PLACES[number], most: number): Place[] {
  const [table, columns, factors] = of
  const found = columnsOf(log, table, columns)
  if (found === null) {
    return []
  }
  const [lat, lon, alt] = found.columns.map((column, i) => column.values.map(value => value * factors[i]!))
  const step = Math.max(1, Math.ceil(found.table.time.length / most))

  return Array.from(found.table.time, (time, i) => ({ time, lat: lat![i]!, lon: lon![i]!, alt: alt![i]! }))
    // (a GPS without a fix may say a place near 0, 0)
    .filter((place, i) => i % step === 0 && Math.hypot(place.lat, place.lon) > 0.01)
}

/**
 * Where a log's vehicle flew.
 *
 * @param log the log
 * @param most about how many places there may be
 * @returns the places
 */
export function trackOf(log: Log, most = 5000): Place[] {
  return placesOf(log, PLACES.find(([name, names]) => columnsOf(log, name, names) !== null) ?? PLACES[0]!, most)
}

/**
 * Where each of a log's sensors and estimates had the vehicle.
 *
 * @param log the log
 * @param most about how many places each may have
 * @returns the places, by the table they are of
 */
export function tracksOf(log: Log, most = 3000): { name: string, places: Place[] }[] {
  const names = (table: string): string[] => [...log.tables.keys()].filter(name => name.replace(/\[\d+\]$/u, '') === table)

  return [...PLACES, ...OTHERS]
    .flatMap(([table, columns, factors]) => names(table)
      .map(name => ({ name, places: placesOf(log, [name, columns, factors], most) })))
    .filter(({ places }) => places.length > 1)
}
