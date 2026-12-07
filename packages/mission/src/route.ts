// The route as it is drawn and read: what is between the items, where a jump goes, and the places that are not flown to.
import { type Pin, type Position, distanceBetween, placeOf } from './geometry'
import { FRAME_ABOVE_HOME, FRAME_ABSOLUTE, FRAME_TERRAIN, type Plan, type PlanItem } from './model'

/** What is between an item and the one flown to before it. */
export interface Leg {
  /** Metres. */
  distance: number
  /** Degrees clockwise from north. */
  bearing: number
  /** How steep it is (%), or null when the altitudes are not measured from the same thing. */
  gradient: number | null
}

/** A jump, on the map. */
export interface Jump {
  /** The jump's item. */
  id: number
  /** The item it leaves. */
  from: number
  /** The item it goes to. */
  to: number
  /** How many times (-1: for ever). */
  times: number
}

/** A loiter, on the map. */
export interface Loiter extends Position {
  /** The item. */
  id: number
  /** Metres. */
  radius: number
}

/** Places that are not flown to: DO_LAND_START (a place to look for), the points of interest. */
const MARKS = new Set([189, 195, 201])

/** MAV_CMD_DO_JUMP, the spline waypoint. */
const JUMP = 177
const SPLINE = 82

/** How far the loiters say they turn (the one for a time says only which way). */
const RADII: Readonly<Record<number, (item: PlanItem) => number | null>> = {
  17: item => item.p3, 18: item => item.p3, 19: () => 0, 31: item => item.p2,
}

/**
 * The bearing from a place to another.
 *
 * @param a the place
 * @param b the other
 * @returns degrees clockwise from north
 */
export function bearingBetween(a: Position, b: Position): number {
  const middle = ((a.lat + b.lat) / 2) * Math.PI / 180
  const angle = Math.atan2((b.lon - a.lon) * Math.cos(middle), b.lat - a.lat) * 180 / Math.PI

  return (angle + 360) % 360
}

/** A place with a height. */
interface High extends Position {
  /** Metres. */
  alt: number | null
  /** The frame. */
  frame: number
}

/**
 * The leg between two places.
 *
 * @param a one
 * @param b the other
 * @returns the leg
 */
function legBetween(a: High, b: High): Leg {
  const distance = distanceBetween(a, b)
  const known = [a.alt !== null, b.alt !== null, a.frame === b.frame, distance > 0].every(Boolean)

  return { distance, bearing: bearingBetween(a, b), gradient: known ? (b.alt! - a.alt!) / distance * 100 : null }
}

/**
 * The legs of a plan.
 *
 * @param plan the plan
 * @param home where it begins, if that is known
 * @returns the leg that leads to each item, by its id
 */
export function legsOf(plan: Plan, home: Position | null): Map<number, Leg> {
  const start = home === null ? [] : [{ id: -1, lat: home.lat, lon: home.lon, alt: 0, frame: FRAME_ABOVE_HOME }]
  const places = [...start, ...plan.items.flatMap(item => {
    const at = placeOf(item)

    return at === null ? [] : [{ id: item.id, ...at, alt: item.alt, frame: item.frame }]
  })]

  return new Map(places.slice(1).map((to, i) => [to.id, legBetween(places[i]!, to)]))
}

/**
 * The places of a plan that are not flown to.
 *
 * @param plan the plan
 * @returns the pins
 */
export function marksOf(plan: Plan): Pin[] {
  return plan.items.flatMap((item, i) => {
    const { lat, lon } = item
    const set = [lat, lon].every(one => one !== null && one !== 0)

    return set && MARKS.has(item.command) ? [{ id: item.id, number: i + 1, lat: lat!, lon: lon! }] : []
  })
}

/**
 * The jumps of a plan.
 *
 * @param plan the plan
 * @returns the jumps that leave a place and come to one
 */
export function jumpsOf(plan: Plan): Jump[] {
  const { items } = plan

  const jumps = items.map((item, i) => ({ item, i })).filter(({ item }) => item.command === JUMP && (item.p1 ?? 0) > 0)

  return jumps.flatMap(({ item, i }) => {
    const from = items.slice(0, i).findLast(one => placeOf(one) !== null)
    const to = items.slice(item.p1! - 1).find(one => placeOf(one) !== null)

    return from && to ? [{ id: item.id, from: from.id, to: to.id, times: Number(item.p2) }] : []
  })
}

/**
 * How far from its place an item turns.
 *
 * @param item the item
 * @param usual the radius of those that do not say (m)
 * @returns metres, or 0 for one that does not turn
 */
function radiusOf(item: PlanItem, usual: number): number {
  const radius = RADII[item.command]

  return radius === undefined ? 0 : Math.abs(Number(radius(item))) || usual
}

/**
 * The loiters of a plan.
 *
 * @param plan the plan
 * @param usual the radius of those that do not say (m)
 * @returns the loiters that are circles
 */
export function loitersOf(plan: Plan, usual: number): Loiter[] {
  return plan.items.flatMap(item => {
    const at = placeOf(item)
    const radius = radiusOf(item, usual)

    return at && radius > 0 ? [{ ...at, id: item.id, radius }] : []
  })
}

/**
 * The items that come after a curve and not a straight line.
 *
 * @param plan the plan
 * @returns their ids
 */
export function splinesOf(plan: Plan): Set<number> {
  return new Set(plan.items.filter(item => item.command === SPLINE).map(item => item.id))
}

/** A point of a picture. */
interface Spot {
  /** To the right. */
  x: number
  /** Down. */
  y: number
}

/** How many pieces a curve is drawn of. */
const PIECES = 16

/**
 * The speed a curve leaves or comes to a point with: along the way past it at a spline, else along the leg.
 *
 * @param points the points of the route
 * @param i the point
 * @param curved whether it is a spline
 * @param leg the leg's end and start, apart
 * @returns the speed
 */
function speedAt(points: readonly Spot[], i: number, curved: boolean, leg: Spot): Spot {
  const [before, after] = [points[i - 1], points[i + 1]]

  return curved && before && after ? { x: (after.x - before.x) / 2, y: (after.y - before.y) / 2 } : leg
}

/**
 * The leg to a point of the route as it is drawn (ArduPilot's splines are Hermite's: at a spline the vehicle goes the way from
 * the point before to the one after).
 *
 * @param points the points of the route
 * @param i the point the leg comes to
 * @param curved whether a point is a spline
 * @returns the points of the line, the two ends included
 */
export function curveTo(points: readonly Spot[], i: number, curved: (i: number) => boolean): Spot[] {
  const [a, b] = [points[i - 1]!, points[i]!]
  if (!curved(i)) {
    return [a, b]
  }
  const leg = { x: b.x - a.x, y: b.y - a.y }
  const [u, v] = [speedAt(points, i - 1, curved(i - 1), leg), speedAt(points, i, true, { x: 0, y: 0 })]

  return Array.from({ length: PIECES + 1 }, (_, step) => {
    const t = step / PIECES
    const [h0, h1, h2, h3] = [
      2 * t ** 3 - 3 * t ** 2 + 1, t ** 3 - 2 * t ** 2 + t, 3 * t ** 2 - 2 * t ** 3, t ** 3 - t ** 2,
    ] as const

    return { x: h0 * a.x + h1 * u.x + h2 * b.x + h3 * v.x, y: h0 * a.y + h1 * u.y + h2 * b.y + h3 * v.y }
  })
}

/**
 * The altitude an item has when it keeps its height over the ground.
 *
 * @param item the item
 * @param ground the ground's height under it (m above the sea)
 * @param home the ground's height at home
 * @returns metres in the item's own frame
 */
export function overGround(item: PlanItem, ground: number, home: number): number | null {
  const over: Record<number, number> = { [FRAME_ABSOLUTE]: ground, [FRAME_TERRAIN]: 0 }

  return item.alt === null ? null : Math.round(item.alt + (over[item.frame] ?? ground - home))
}
