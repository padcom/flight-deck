// Files of fences and rally points: waypoint files whose items are fences or rally points, as Mission Planner writes them, and
// its older ones, of a fence (`.fen`: the return point, then the corners) and of rally points (`.ral`).
import { type Areas, fencesFromWire, fencesToWire, rallyFromWire, rallyToWire } from './areas'
import { formatWaypoints, parseWaypoints } from './waypointFile'
import { fromWire, toWire } from './wire'

/** What a file may be of. */
export type AreaFileKind = 'fence' | 'rally'

/**
 * The fences or the rally points as a file.
 *
 * @param kind which
 * @param areas the areas
 * @returns the text
 */
export function formatAreas(kind: AreaFileKind, areas: Areas): string {
  const items = kind === 'fence' ? fencesToWire(areas) : rallyToWire(areas.rally)

  return formatWaypoints(items.map((item, id) => ({ ...fromWire(item), id })), null)
}

/**
 * The lines of a file that say something.
 *
 * @param text the file
 * @returns each line's parts
 */
function partsOf(text: string): string[][] {
  return text.split(/\r?\n/u).map(line => line.trim()).filter(line => line !== '' && !line.startsWith('#'))
    .map(line => line.split(/[\s,]+/u))
}

/**
 * Reads an old file of rally points.
 *
 * @param text the file
 * @returns the rally points
 */
function readRally(text: string): Partial<Areas> {
  const rally = partsOf(text).filter(([word]) => word === 'RALLY')
    .map(([, lat, lon, alt]) => ({ lat: Number(lat), lon: Number(lon), alt: Number(alt) }))

  return { rally }
}

/**
 * Reads an old file of a fence.
 *
 * @param text the file
 * @returns the fence
 */
function readFence(text: string): Partial<Areas> {
  const [back, ...corners] = partsOf(text).map(([lat, lon]) => ({ lat: Number(lat), lon: Number(lon) }))
    .filter(({ lat, lon }) => Number.isFinite(lat + lon))
  const points = JSON.stringify(corners[0]) === JSON.stringify(corners.at(-1)) ? corners.slice(0, -1) : corners

  return points.length < 3 ? {} : { returnPoint: back!, fences: [{ shape: 'polygon', kind: 'inclusion', points }] }
}

/**
 * Reads a waypoint file of fences or rally points.
 *
 * @param text the file
 * @returns them
 */
function readItems(text: string): Partial<Areas> {
  const items = parseWaypoints(text).map(toWire)

  return { ...fencesFromWire(items), rally: rallyFromWire(items) }
}

/** What reads the older files. */
const OLD: Readonly<Record<AreaFileKind, (text: string) => Partial<Areas>>> = { fence: readFence, rally: readRally }

/**
 * Reads a file of fences or of rally points.
 *
 * @param kind which
 * @param text the file
 * @returns what it has of that kind, or null for nothing
 */
export function parseAreas(kind: AreaFileKind, text: string): Partial<Areas> | null {
  const read = /^\uFEFF?QGC WPL/u.test(text) ? readItems : OLD[kind]
  const { fences, returnPoint, rally } = { fences: [], returnPoint: null, rally: [], ...read(text) }
  const found = { fence: { fences, returnPoint }, rally: { rally } }

  return { fence: fences, rally }[kind].length === 0 ? null : found[kind]
}
