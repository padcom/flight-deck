// Where pictures were taken: as the camera's messages in a log say, or where the vehicle was at a time.
import { type Log, type LogTable, columnOf } from './table'

/** Where a picture was taken. */
export interface Shot {
  /** Degrees. */
  lat: number
  /** Degrees. */
  lon: number
  /** Metres above the sea. */
  alt: number
  /** How the camera was turned (degrees), when the log says so. */
  attitude: { roll: number, pitch: number, yaw: number } | null
}

/** The columns of a place in ArduPilot's logs, and what each is multiplied by. */
const GPS: [columns: string[], factors: number[]] = [['Lat', 'Lng', 'Alt'], [1, 1, 1]]

/** Where a vehicle's place is said, the best first: the table, its columns, and what each is multiplied by. */
const PLACES: readonly (readonly [table: string, columns: string[], factors: number[]])[] = [
  ['POS', ...GPS],
  ['GPS', ...GPS],
  ['GLOBAL_POSITION_INT', ['lat', 'lon', 'alt'], [1e-7, 1e-7, 1e-3]],
]

/** How far apart (s) two places may be for one between them to be known. */
const GAP = 3

/**
 * The values of columns of a table.
 *
 * @param log the log
 * @param table the table
 * @param names the columns
 * @returns the table and each column's values, or null when one is missing
 */
function valuesOf(log: Log, table: string, names: readonly string[]): { table: LogTable, values: Float64Array[] } | null {
  const found = names.map(name => columnOf(log, table, name))

  return found.some(one => one === null) ? null : { table: found[0]!.table, values: found.map(one => one!.column.values) }
}

/**
 * A place, unless it is none.
 *
 * @param place its latitude, longitude and height
 * @param attitude how the camera was turned
 * @returns the place, or null when the vehicle did not know
 */
function known(place: readonly number[], attitude: Shot['attitude'] = null): Shot | null {
  const [lat, lon, alt] = place as [number, number, number]

  return lat === 0 && lon === 0 ? null : { lat, lon, alt, attitude }
}

/**
 * A place of a table.
 *
 * @param columns its columns
 * @param factors what each is multiplied by
 * @param i which place
 * @returns its latitude, longitude and height
 */
function placeAt(columns: readonly Float64Array[], factors: readonly number[], i: number): number[] {
  return columns.map((values, column) => values[i]! * factors[column]!)
}

/**
 * A place between two.
 *
 * @param a the one
 * @param b the other
 * @param part how far from the one to the other (0 to 1)
 * @returns the place, or null when one of them is none
 */
function between(a: readonly number[], b: readonly number[], part: number): Shot | null {
  return known(a) === null || known(b) === null ? null : known(a.map((value, i) => value + (b[i]! - value) * part))
}

/**
 * Where a camera took its pictures.
 *
 * @param log the log
 * @param table the camera's table
 * @returns a place for each picture
 */
export function shotsOf(log: Log, table: string): (Shot | null)[] {
  const places = valuesOf(log, table, ['Lat', 'Lng', 'Alt'])
  const turned = valuesOf(log, table, ['R', 'P', 'Y'])?.values
  if (places === null) {
    return []
  }

  return Array.from(places.table.time, (_, i) => {
    const [roll, pitch, yaw] = turned?.map(values => values[i]!) ?? []

    return known(places.values.map(values => values[i]!), yaw === undefined ? null : { roll: roll!, pitch: pitch!, yaw })
  })
}

/**
 * Where the vehicle was at times.
 *
 * @param log the log
 * @param times the times (s from the log's beginning)
 * @param by the table that says where it was (none: the best there is)
 * @returns a place for each time: null when that is not known
 */
export function placesAt(log: Log, times: readonly number[], by?: string): (Shot | null)[] {
  const all = by === undefined ? PLACES : [[by, ...GPS] as const]
  const [name, names, factors] = all.find(one => valuesOf(log, one[0], one[1]) !== null) ?? PLACES[0]!
  const found = valuesOf(log, name, names)
  if (found === null) {
    return times.map(() => null)
  }
  const { time } = found.table

  return times.map(at => {
    const next = time.findIndex(one => one >= at)
    const gap = time[next]! - time[next - 1]!
    // Before the first, after the last, or where nothing was noted for a while.
    if (!(gap <= GAP)) {
      return null
    }
    const part = gap === 0 ? 0 : (at - time[next - 1]!) / gap

    return between(placeAt(found.values, factors, next - 1), placeAt(found.values, factors, next), part)
  })
}

/**
 * Where pictures were taken, by when the camera's messages were noted.
 *
 * @param log the log
 * @param table the camera's table
 * @param delay how long after its message a picture was taken (s)
 * @param by the table that says where the vehicle was (none: the best there is)
 * @returns where each was taken (null: not known)
 */
export function shotsAfter(log: Log, table: string, delay: number, by?: string): (Shot | null)[] {
  const said = shotsOf(log, table)
  const times = log.tables.get(table)?.time ?? []

  return placesAt(log, Array.from(times, time => time + delay), by)
    .map((place, i) => place && { ...place, attitude: said[i]?.attitude ?? null })
}
