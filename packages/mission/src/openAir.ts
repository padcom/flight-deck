// Airspaces of OpenAir files, the text glider pilots' programs exchange them in: a record to the line, its kind first.
import { type Position, offsetPlace } from './geometry'
import { bearingBetween } from './route'
import type { Shape } from './shape'

/** Metres of a nautical mile and of a foot. */
const NAUTICAL_M = 1852
const FOOT_M = 0.3048

/** How far apart the places of an arc are (degrees). */
const ARC_STEP = 10

/** An airspace as it is read. */
interface Reading {
  name: string
  kind: string
  floor: Pick<Shape, 'floor' | 'sea'>
  points: Position[]
  /** The centre of the arcs that follow. */
  centre: Position | null
  /** Which way round they go. */
  clockwise: boolean
}

/** A latitude and a longitude: degrees, and minutes and seconds as they are given. */
const PLACE = /(?<lat>[\d:.]+)\s*(?<ns>[NS])[\s,]*(?<lon>[\d:.]+)\s*(?<ew>[EW])/giu

/**
 * Degrees.
 *
 * @param text degrees, minutes and seconds, apart by colons
 * @param side the side of the earth
 * @returns the degrees
 */
function degrees(text: string, side: string): number {
  const [whole, minutes = 0, seconds = 0] = text.split(':').map(Number)

  return ('SW'.includes(side.toUpperCase()) ? -1 : 1) * (whole! + minutes / 60 + seconds / 3600)
}

/**
 * The places of a text.
 *
 * @param text the text
 * @returns the places
 */
function placesIn(text: string): Position[] {
  return [...text.matchAll(PLACE)].map(({ groups }) => ({
    lat: degrees(groups!.lat!, groups!.ns!), lon: degrees(groups!.lon!, groups!.ew!),
  }))
}

/** How airspaces say where they begin: a flight level, or a height in feet or metres above the ground or the sea. */
const LEVEL = /^FL\s*(?<level>\d+)/iu
const HEIGHT = /^(?<height>[\d.]+)\s*(?<unit>FT|F|M)?\b\s*(?<ground>AGL|GND|SFC|ASFC)?/iu

/**
 * Where an airspace begins.
 *
 * @param text what the file says
 * @returns the height; on the ground for one that isn't understood
 */
function floorOf(text: string): Reading['floor'] {
  const level = LEVEL.exec(text)
  if (level) {
    return { floor: Math.floor(Number(level[1]) * 100 * FOOT_M), sea: true }
  }
  const [, height, unit, ground] = HEIGHT.exec(text) ?? ['', '0', 'M', 'GND']

  return { floor: Math.floor(Number(height) * (/^M$/iu.test(String(unit)) ? 1 : FOOT_M)), sea: ground === undefined }
}

/**
 * The places of an arc.
 *
 * @param reading the airspace: the centre, and which way round
 * @param radius metres
 * @param from the bearing it begins at
 * @param to the bearing it ends at
 * @returns the places
 */
function arc(reading: Reading, radius: number, from: number, to: number): Position[] {
  const { centre } = reading
  const way = reading.clockwise ? 1 : -1
  const sweep = (way * (to - from) % 360 + 360) % 360 || 360
  const count = Math.ceil(sweep / ARC_STEP)

  return centre ? Array.from({ length: count + 1 }, (_, i) => offsetPlace(centre, radius, from + way * i * sweep / count)) : []
}

/**
 * The arc between two places.
 *
 * @param reading the airspace
 * @param text the places
 * @returns the places of it
 */
function arcBetween(reading: Reading, text: string): Position[] {
  const [a, b] = placesIn(text)
  const { centre } = reading
  if (!a || !b || !centre) {
    return []
  }
  const unit = offsetPlace(centre, 1, 45)
  const [x, y] = [(a.lon - centre.lon) / (unit.lon - centre.lon), (a.lat - centre.lat) / (unit.lat - centre.lat)]
  const radius = Math.hypot(x, y) * Math.SQRT1_2

  return [a, ...arc(reading, radius, bearingBetween(centre, a), bearingBetween(centre, b)).slice(1, -1), b]
}

/** What each record says of the airspace that is read. */
const RECORDS: Readonly<Record<string, (reading: Reading, text: string) => void>> = {
  AN: (reading, text) => {
    reading.name = text
  },
  AL: (reading, text) => {
    reading.floor = floorOf(text)
  },
  DP: (reading, text) => {
    reading.points.push(...placesIn(text).slice(0, 1))
  },
  V: (reading, text) => {
    reading.centre = placesIn(text)[0] ?? reading.centre
    reading.clockwise = /^D\s*=/iu.test(text) ? text.includes('+') : reading.clockwise
  },
  DC: (reading, text) => {
    reading.points.push(...arc({ ...reading, clockwise: true }, Number.parseFloat(text) * NAUTICAL_M, 0, 360).slice(0, -1))
  },
  DA: (reading, text) => {
    const [radius, from, to] = text.split(',').map(Number)
    reading.points.push(...arc(reading, radius! * NAUTICAL_M, from!, to!))
  },
  DB: (reading, text) => {
    reading.points.push(...arcBetween(reading, text))
  },
}

/**
 * The records of a file.
 *
 * @param text the file
 * @returns each record's kind, and what it says
 */
function recordsOf(text: string): { kind: string, says: string }[] {
  return text.split(/\r?\n/u).map(line => line.replace(/\*.*$/u, '').trim()).filter(line => line !== '').map(line => {
    const { kind, says } = /^(?<kind>[A-Z]+)\s*(?<says>.*)$/iu.exec(line)?.groups ?? { kind: '', says: '' }

    return { kind: kind!.toUpperCase(), says: says! }
  })
}

/**
 * The airspaces of an OpenAir file.
 *
 * @param text the file
 * @returns their shapes, named
 */
export function fromOpenAir(text: string): Shape[] {
  const all: Reading[] = []
  for (const { kind, says } of recordsOf(text)) {
    if (kind === 'AC') {
      all.push({ name: '', kind: says, floor: { floor: 0, sea: false }, points: [], centre: null, clockwise: true })
    } else {
      all.slice(-1).forEach(reading => RECORDS[kind]?.(reading, says))
    }
  }
  const rounded = (value: number): number => Math.round(value * 1e5) / 1e5

  return all.filter(({ points }) => points.length > 2).map(({ name, kind, floor, points }) => ({
    closed: true, name: [name, kind].filter(Boolean).join(' · '), ...floor,
    points: points.map(({ lat, lon }) => ({ lat: rounded(lat), lon: rounded(lon) })),
  }))
}
