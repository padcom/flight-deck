// Places written as UTM and MGRS (WGS 84), and read from what a person types: degrees, UTM or MGRS. Transverse Mercator by
// Krüger's series.
import type { Position } from './geometry'

/** How places are written. */
export const COORDINATE_FORMATS = ['degrees', 'utm', 'mgrs'] as const

/** One of them. */
export type CoordinateFormat = typeof COORDINATE_FORMATS[number]

/** A place of the UTM grid. */
export interface Utm {
  /** The zone, 1 to 60. */
  zone: number
  /** Whether it is north of the equator. */
  north: boolean
  /** Metres. */
  easting: number
  /** Metres. */
  northing: number
}

/** The ellipsoid: its radius (m) and flattening; the third flattening, the scale at a zone's middle, and the false easting. */
const A = 6378137
const F = 1 / 298.257223563
const N = F / (2 - F)
const E = Math.sqrt(F * (2 - F))
const K0 = 0.9996
const MIDDLE = 500_000
const SOUTH = 10_000_000
const RADIUS = A / (1 + N) * (1 + N ** 2 / 4 + N ** 4 / 64)

/** Krüger's series, to the plane and back, and of the latitude. */
const ALPHA = [N / 2 - 2 * N ** 2 / 3 + 5 * N ** 3 / 16, 13 * N ** 2 / 48 - 3 * N ** 3 / 5, 61 * N ** 3 / 240]
const BETA = [N / 2 - 2 * N ** 2 / 3 + 37 * N ** 3 / 96, N ** 2 / 48 + N ** 3 / 15, 17 * N ** 3 / 480]
const DELTA = [2 * N - 2 * N ** 2 / 3 - 2 * N ** 3, 7 * N ** 2 / 3 - 8 * N ** 3 / 5, 56 * N ** 3 / 15]

const BANDS = 'CDEFGHJKLMNPQRSTUVWX'
const COLUMNS = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ']
const ROWS = 'ABCDEFGHJKLMNPQRSTUV'
const RAD = Math.PI / 180

/**
 * The sum of a series.
 *
 * @param series its factors
 * @param term what each is multiplied by
 * @returns the sum
 */
function sum(series: readonly number[], term: (j: number) => number): number {
  return series.reduce((total, factor, i) => total + factor * term(2 * (i + 1)), 0)
}

/** The zones that are wider than six degrees (Norway's and Svalbard's): where they are. */
const WIDE = [
  { south: 56, north: 64, west: 3, east: 12, zone: 32 },
  { south: 72, north: 84, west: 0, east: 9, zone: 31 },
  { south: 72, north: 84, west: 9, east: 21, zone: 33 },
  { south: 72, north: 84, west: 21, east: 33, zone: 35 },
  { south: 72, north: 84, west: 33, east: 42, zone: 37 },
] as const

/**
 * The zone of a place.
 *
 * @param at the place
 * @returns 1 to 60
 */
function zoneOf(at: Position): number {
  const wide = WIDE.find(({ south, north, west, east }) => (
    [at.lat >= south, at.lat < north, at.lon >= west, at.lon < east].every(Boolean)
  ))

  return wide?.zone ?? Math.floor((((at.lon + 180) % 360) + 360) % 360 / 6) + 1
}

/**
 * A place on the UTM grid.
 *
 * @param at the place
 * @param zone the zone (default: the place's own)
 * @returns it
 */
export function toUtm(at: Position, zone = zoneOf(at)): Utm {
  const sin = Math.sin(at.lat * RAD)
  const t = Math.sinh(Math.atanh(sin) - E * Math.atanh(E * sin))
  const east = (at.lon - (zone * 6 - 183)) * RAD
  const xi = Math.atan2(t, Math.cos(east))
  const eta = Math.atanh(Math.sin(east) / Math.sqrt(1 + t * t))
  const y = K0 * RADIUS * (xi + sum(ALPHA, j => Math.sin(j * xi) * Math.cosh(j * eta)))

  return {
    zone, north: at.lat >= 0, northing: at.lat >= 0 ? y : y + SOUTH,
    easting: MIDDLE + K0 * RADIUS * (eta + sum(ALPHA, j => Math.cos(j * xi) * Math.sinh(j * eta))),
  }
}

/** A transverse Mercator grid. */
export interface Grid {
  /** The scale at its middle. */
  scale: number
  /** The longitude of its middle (degrees). */
  lon: number
  /** The easting of its middle (m). */
  easting: number
  /** The northing of the equator (m). */
  northing: number
}

/**
 * The place of a point of a transverse Mercator grid.
 *
 * @param grid the grid
 * @param easting metres
 * @param northing metres
 * @returns the place
 */
export function fromGrid(grid: Grid, easting: number, northing: number): Position {
  const xi = (northing - grid.northing) / grid.scale / RADIUS
  const eta = (easting - grid.easting) / grid.scale / RADIUS
  const x = xi - sum(BETA, j => Math.sin(j * xi) * Math.cosh(j * eta))
  const y = eta - sum(BETA, j => Math.cos(j * xi) * Math.sinh(j * eta))
  const chi = Math.asin(Math.sin(x) / Math.cosh(y))

  return {
    lat: (chi + sum(DELTA, j => Math.sin(j * chi))) / RAD,
    lon: grid.lon + Math.atan2(Math.sinh(y), Math.cos(x)) / RAD,
  }
}

/**
 * The place of a point of the UTM grid.
 *
 * @param utm the point
 * @returns the place
 */
export function fromUtm(utm: Utm): Position {
  const grid = { scale: K0, lon: utm.zone * 6 - 183, easting: MIDDLE, northing: utm.north ? 0 : SOUTH }

  return fromGrid(grid, utm.easting, utm.northing)
}

/**
 * How far north of the equator a latitude is on a grid of scale 1.
 *
 * @param lat degrees
 * @returns metres
 */
export function northingOf(lat: number): number {
  const { northing } = toUtm({ lat: Math.abs(lat), lon: 3 }, 31)

  return Math.sign(lat) * northing / K0
}

/**
 * The letter of a place's band of latitude.
 *
 * @param lat degrees
 * @returns the letter
 */
function bandOf(lat: number): string {
  return BANDS[Math.min(19, Math.max(0, Math.floor((lat + 80) / 8)))]!
}

/**
 * A place in MGRS, to the metre.
 *
 * @param at the place
 * @returns such as `34U DC 12345 67890`
 */
function mgrsOf(at: Position): string {
  const { zone, easting, northing } = toUtm(at)
  const column = COLUMNS[(zone - 1) % 3]![Math.floor(easting / 100_000) - 1]!
  const row = ROWS[(Math.floor(northing / 100_000) + (zone % 2 === 0 ? 5 : 0)) % 20]!
  const [e, n] = [easting, northing].map(metres => String(Math.floor(metres % 100_000)).padStart(5, '0'))

  return `${zone}${bandOf(at.lat)} ${column}${row} ${e} ${n}`
}

/** What writes a place. */
const WRITERS: Record<CoordinateFormat, (at: Position) => string> = {
  degrees: ({ lat, lon }) => `${lat.toFixed(7)}, ${lon.toFixed(7)}`,
  utm: at => {
    const { zone, easting, northing } = toUtm(at)

    return `${zone}${bandOf(at.lat)} ${easting.toFixed(1)} ${northing.toFixed(1)}`
  },
  mgrs: mgrsOf,
}

/**
 * A place as it is written. Beyond 80° south and 84° north there is no UTM: it is in degrees.
 *
 * @param at the place
 * @param format how
 * @returns the text
 */
export function formatPlace(at: Position, format: CoordinateFormat): string {
  return WRITERS[at.lat < -80 || at.lat > 84 ? 'degrees' : format](at)
}

/**
 * Reads MGRS.
 *
 * @param parts what its parts are: the zone, the band, the column, the row, the digits
 * @returns the place, or null
 */
function readMgrs(parts: readonly string[]): Position | null {
  const [zone, band, column, row, digits] = [Number(parts[0]), parts[1]!, parts[2]!, parts[3]!, parts[4]!.replaceAll(' ', '')]
  const half = digits.length / 2
  const [e, n] = [digits.slice(0, half), digits.slice(half)].map(text => Number(text.padEnd(5, '0')))
  const at = COLUMNS[(zone - 1) % 3]!.indexOf(column)
  const line = (ROWS.indexOf(row) - (zone % 2 === 0 ? 5 : 0) + 20) % 20
  const south = -80 + 8 * BANDS.indexOf(band)
  // (the rows begin again every 2000 km: the one that is not under the band's southern edge)
  const { northing, north } = toUtm({ lat: south, lon: zone * 6 - 183 }, zone)
  const least = Math.floor(northing / 100_000)
  const hundreds = least + (((line - least) % 20) + 20) % 20
  const sound = Number.isInteger(half) && at >= 0

  return sound ? fromUtm({ zone, north, easting: (at + 1) * 100_000 + e!, northing: hundreds * 100_000 + n! }) : null
}

/**
 * Reads degrees.
 *
 * @param parts the latitude and the longitude
 * @returns the place
 */
function readDegrees(parts: readonly string[]): Position {
  return { lat: Number(parts[0]), lon: Number(parts[1]) }
}

/**
 * Reads UTM.
 *
 * @param parts the zone, the band, the easting and the northing
 * @returns the place
 */
function readUtm(parts: readonly string[]): Position {
  return fromUtm({ zone: Number(parts[0]), north: parts[1]! >= 'N', easting: Number(parts[2]), northing: Number(parts[3]) })
}

/** What places are typed as. */
const READERS: readonly { pattern: RegExp, read(parts: readonly string[]): Position | null }[] = [
  { pattern: /^(?<a>-?\d+(?:\.\d+)?)°?[\s,;]+(?<b>-?\d+(?:\.\d+)?)°?$/u, read: readDegrees },
  { pattern: /^(?<a>\d{1,2})\s*(?<b>[C-HJ-NP-X])\s+(?<c>\d{6}(?:\.\d+)?)[\s,;]+(?<d>\d{1,8}(?:\.\d+)?)$/u, read: readUtm },
  {
    pattern: /^(?<a>\d{1,2})\s*(?<b>[C-HJ-NP-X])\s*(?<c>[A-HJ-NP-Z])(?<d>[A-HJ-NP-V])\s*(?<e>\d{1,5}\s*\d{1,5})$/u,
    read: readMgrs,
  },
]

/**
 * Whether a place is on the globe.
 *
 * @param at the place
 * @returns true when it is
 */
function onGlobe(at: Position): boolean {
  return Math.abs(at.lat) <= 90 && Math.abs(at.lon) <= 180
}

/**
 * Reads a place a person typed.
 *
 * @param text degrees, UTM or MGRS
 * @returns the place, or null when it is none
 */
export function readPlace(text: string): Position | null {
  const tidy = text.trim().toUpperCase()
  const places = READERS.map(({ pattern, read }) => {
    const found = pattern.exec(tidy)

    return found && read(found.slice(1))
  })

  return places.find(at => at !== null && onGlobe(at)) ?? null
}
