// The mission seen from the side: the ground under its route, and how high it flies over it.
import { type Position, distanceBetween, placeOf } from './geometry'
import { FRAME_ABSOLUTE, FRAME_TERRAIN, type PlanItem } from './model'

/** A place of the route. */
export interface RoutePoint extends Position {
  /** The item's altitude (m, as its frame has it). */
  alt: number
  /** The item's frame. */
  frame: number
}

/** A place along the route. */
export interface Sample extends Position {
  /** How far along (m). */
  distance: number
  /** Which leg it is on, from 0. */
  leg: number
  /** How far along the leg (0 … 1). */
  part: number
}

/** A place of the picture. */
export interface ProfilePoint {
  /** How far along the route (m). */
  distance: number
  /** How high the ground is (m above the sea; null: not known). */
  ground: number | null
  /** How high the vehicle is (m above the sea; null: not known). */
  flown: number | null
}

/**
 * The places a mission flies to.
 *
 * @param items the mission's items
 * @returns the places
 */
export function routeOf(items: readonly PlanItem[]): RoutePoint[] {
  return items.flatMap(item => {
    const place = placeOf(item)

    return place === null || item.alt === null ? [] : [{ ...place, alt: item.alt, frame: item.frame }]
  })
}

/**
 * Places along a route, its own among them.
 *
 * @param route the route
 * @param count about how many
 * @returns the places
 */
export function samplesOf(route: readonly Position[], count: number): Sample[] {
  const lengths = route.slice(1).map((to, i) => distanceBetween(route[i]!, to))
  const total = lengths.reduce((sum, length) => sum + length, 0)
  let before = 0
  const samples = lengths.flatMap((length, leg) => {
    const steps = Math.max(1, Math.round(length / total * count) || 1)
    const [from, to, start] = [route[leg]!, route[leg + 1]!, before]
    before += length

    return Array.from({ length: steps + 1 }, (_, i): Sample => {
      const part = i / steps

      return {
        lat: from.lat + (to.lat - from.lat) * part, lon: from.lon + (to.lon - from.lon) * part,
        distance: start + length * part, leg, part,
      }
    })
  })

  return samples
}

/**
 * How high above the sea an altitude is.
 *
 * @param point the altitude and its frame
 * @param point.alt the altitude
 * @param point.frame the frame
 * @param ground the ground there
 * @param home the ground at home
 * @returns the height, or null when the ground it is counted from is not known
 */
function heightOf(point: RoutePoint, ground: number | null, home: number | null): number | null {
  if (point.frame === FRAME_ABSOLUTE) {
    return point.alt
  }
  const base = point.frame === FRAME_TERRAIN ? ground : home

  return base === null ? null : base + point.alt
}

/**
 * The picture of a route.
 *
 * @param route the route
 * @param samples the places along it
 * @param grounds how high the ground is at each (m above the sea; null: not known)
 * @param home how high the ground is at home
 * @returns the picture
 */
export function profileOf(
  route: readonly RoutePoint[], samples: readonly Sample[], grounds: readonly (number | null)[], home: number | null,
): ProfilePoint[] {
  return samples.map(({ distance, leg, part }, i) => {
    const ground = grounds[i] ?? null
    const [from, to] = [heightOf(route[leg]!, ground, home), heightOf(route[leg + 1]!, ground, home)]

    return { distance, ground, flown: from === null || to === null ? null : from + (to - from) * part }
  })
}

/**
 * How close to the ground a route comes.
 *
 * @param points its picture
 * @returns the least height over the ground (m), or null when none is known
 */
export function leastClearance(points: readonly ProfilePoint[]): number | null {
  const all = points.flatMap(({ ground, flown }) => (ground === null || flown === null ? [] : [flown - ground]))

  return all.length === 0 ? null : Math.min(...all)
}

/**
 * Text for XML.
 *
 * @param text the text
 * @returns it, its special characters escaped
 */
function escaped(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

/**
 * A mission as a KML file: its route and its points.
 *
 * @param name its name
 * @param items its items
 * @returns the file
 */
export function formatKml(name: string, items: readonly PlanItem[]): string {
  const places = routeOf(items).map(({ lat, lon, alt, frame }) => ({ at: `${lon},${lat},${alt}`, frame }))
  const mode = places.every(({ frame }) => frame === FRAME_ABSOLUTE) ? 'absolute' : 'relativeToGround'
  const shape = (tag: string, at: string): string => (
    `<${tag}><altitudeMode>${mode}</altitudeMode><coordinates>${at}</coordinates></${tag}>`
  )
  const points = places.map(({ at }, i) => `<Placemark><name>${i + 1}</name>${shape('Point', at)}</Placemark>`)
  const line = shape('LineString', places.map(({ at }) => at).join(' '))

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${escaped(name)}</name>
<Placemark><name>${escaped(name)}</name>${line}</Placemark>
${points.join('\n')}
</Document></kml>
`
}
