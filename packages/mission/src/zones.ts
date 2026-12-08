// Whether a mission stays where it may be: within the fences, and out of the zones it should not be in. Its legs are looked at,
// not only its places: each is cut where it crosses an edge, and the middle of every piece is in or out. Splines are taken for
// straight lines.
import { type CircleFence, type Fence, type PolygonFence, isSoundFence } from './areas'
import { type Position, distanceBetween, isFlyTo, offsetPlace, placeOf } from './geometry'
import { FRAME_ABOVE_HOME, type Plan, type PlanItem } from './model'
import { jumpsOf, loitersOf } from './route'
import type { Problem } from './validate'

/** A zone of the air. */
export interface AirZone {
  /** What it is called. */
  name: string
  /** Its corners. */
  points: readonly Position[]
  /** Where it begins (m); nothing: on the ground. */
  floor?: number | undefined
  /** Whether that is above the sea, and not the ground. */
  sea?: boolean | undefined
}

/** Where a mission may be. */
export interface Bounds {
  /** The fences. */
  fences: readonly Fence[]
  /** Whether being in one of the fences to stay in is enough. */
  union: boolean
  /** How far from home it may be (m; null: as far as it likes). */
  radius: number | null
  /** How high above home (m; null: as high as it likes). */
  top: number | null
  /** The zones not to be in. */
  zones: readonly AirZone[]
  /** Home, and its height above the sea where that is known. */
  home: (Position & { alt?: number | null }) | null
  /** The radius of loiters that do not say (m). */
  loiter: number
}

/** A way that is flown to an item, from place to place. */
interface Way {
  /** The item. */
  id: number
  /** The places. */
  places: Position[]
}

/** MAV_CMD_NAV_RETURN_TO_LAUNCH and MAV_CMD_NAV_TAKEOFF. */
const RETURN = 20
const TAKEOFF = 22

/** How many pieces a circle is looked at in. */
const PIECES = 36

/** How much lower than a mission's height a zone over uneven ground may begin (m). */
const UNEVEN_M = 100

/**
 * A place on a flat earth.
 *
 * @param origin where that is flat
 * @param at the place
 * @returns metres east and north
 */
function flat(origin: Position, at: Position): [number, number] {
  const unit = offsetPlace(origin, 1, 45)
  const [east, north] = [(unit.lon - origin.lon) / Math.SQRT1_2, (unit.lat - origin.lat) / Math.SQRT1_2]

  return [(at.lon - origin.lon) / east, (at.lat - origin.lat) / north]
}

/**
 * Whether a place is within corners.
 *
 * @param points the corners
 * @param at the place
 * @returns true when it is
 */
export function isWithin(points: readonly Position[], at: Position): boolean {
  return points.filter((a, i) => {
    const b = points[(i + 1) % points.length]!

    return (a.lat <= at.lat) !== (b.lat <= at.lat) && at.lon < a.lon + (at.lat - a.lat) / (b.lat - a.lat) * (b.lon - a.lon)
  }).length % 2 === 1
}

/**
 * Whether a place is within a fence, whichever kind it is.
 *
 * @param fence the fence
 * @param at the place
 * @returns true when it is
 */
function inFence(fence: Fence, at: Position): boolean {
  return fence.shape === 'circle' ? distanceBetween(fence.centre, at) <= fence.radius : isWithin(fence.points, at)
}

/**
 * Where a leg crosses a line between two places.
 *
 * @param from where the leg begins
 * @param to where it ends
 * @param a the line's beginning
 * @param b the line's end
 * @returns none or one: how much of the leg is before it
 */
function crossing(from: Position, to: Position, a: Position, b: Position): number[] {
  const [x, y, u, v] = [to.lon - from.lon, to.lat - from.lat, b.lon - a.lon, b.lat - a.lat]
  const cross = x * v - y * u
  const [t, s] = [
    ((a.lon - from.lon) * v - (a.lat - from.lat) * u) / cross, ((a.lon - from.lon) * y - (a.lat - from.lat) * x) / cross,
  ]

  return [t >= 0, t <= 1, s >= 0, s <= 1].every(Boolean) ? [t] : []
}

/**
 * Where a leg crosses a polygon's edges.
 *
 * @param points the corners
 * @param from where the leg begins
 * @param to where it ends
 * @returns how much of the leg is before each
 */
function polygonCuts(points: PolygonFence['points'], from: Position, to: Position): number[] {
  return points.flatMap((a, i) => crossing(from, to, a, points[(i + 1) % points.length]!))
}

/**
 * Where a leg crosses a circle.
 *
 * @param circle the circle
 * @param from where the leg begins
 * @param to where it ends
 * @returns how much of the leg is before each
 */
function circleCuts(circle: Pick<CircleFence, 'centre' | 'radius'>, from: Position, to: Position): number[] {
  const [[x, y], [u, v]] = [flat(circle.centre, from), flat(circle.centre, to)]
  const [p, q] = [u - x, v - y]
  const [a, half] = [p * p + q * q, x * p + y * q]
  const root = Math.sqrt(half * half - a * (x * x + y * y - circle.radius ** 2))

  return [(-half - root) / a, (-half + root) / a].filter(t => t > 0 && t < 1)
}

/**
 * The places of a leg that say all of it: its ends, and one between each two crossings.
 *
 * @param from where it begins
 * @param to where it ends
 * @param cuts the crossings
 * @returns the places
 */
function telling(from: Position, to: Position, cuts: readonly number[]): Position[] {
  const all = [0, ...cuts.toSorted((a, b) => a - b), 1]
  const middles = all.slice(1).map((t, i) => (t + all[i]!) / 2)

  return [0, ...middles, 1].map(t => ({ lat: from.lat + (to.lat - from.lat) * t, lon: from.lon + (to.lon - from.lon) * t }))
}

/**
 * Whether any place of a way is one it should not be at.
 *
 * @param way the way
 * @param cuts where a leg crosses something
 * @param bad whether it should not be at a place
 * @returns true when one is
 */
function anyBad(way: Way, cuts: (from: Position, to: Position) => number[], bad: (at: Position) => boolean): boolean {
  return way.places.some((to, i) => {
    const from = way.places[Math.max(0, i - 1)]!

    return telling(from, to, cuts(from, to)).some(bad)
  })
}

/**
 * The ways from each item to the next.
 *
 * @param plan the mission
 * @param home home
 * @returns the ways
 */
function legWays(plan: Plan, home: Position | null): Way[] {
  const stops = plan.items.flatMap(item => {
    const at = item.command === RETURN ? home : placeOf(item)

    return at === null ? [] : [{ id: item.id, at }]
  })

  return stops.map(({ id, at }, i) => {
    const before = stops[i - 1]?.at ?? home

    return { id, places: before === null ? [at] : [before, at] }
  })
}

/**
 * The ways a mission is flown: its legs, its jumps and its circles.
 *
 * @param plan the mission
 * @param bounds home, and how large circles are
 * @returns the ways
 */
function waysOf(plan: Plan, bounds: Bounds): Way[] {
  const places = new Map(plan.items.map(item => [item.id, placeOf(item)]))
  const jumps = jumpsOf(plan).map(({ id, from, to }) => ({ id, places: [places.get(from)!, places.get(to)!] }))
  const circles = loitersOf(plan, bounds.loiter).map(loiter => ({
    id: loiter.id,
    places: Array.from({ length: PIECES + 1 }, (_, i) => offsetPlace(loiter, loiter.radius, i * 360 / PIECES)),
  }))

  return [...legWays(plan, bounds.home), ...jumps, ...circles]
}

/** What is wrong with a way: its message, and what fills it in. */
export type Wrong = Pick<Problem, 'key' | 'params'>

/**
 * Where a leg crosses a fence.
 *
 * @param fence the fence
 * @param from where the leg begins
 * @param to where it ends
 * @returns the crossings
 */
function fenceCuts(fence: Fence, from: Position, to: Position): number[] {
  return fence.shape === 'circle' ? circleCuts(fence, from, to) : polygonCuts(fence.points, from, to)
}

/**
 * What is wrong with a way by the fences.
 *
 * @param way the way
 * @param bounds the fences
 * @returns the problems
 */
function fenceWrongs(way: Way, bounds: Bounds): Wrong[] {
  const sound = bounds.fences.filter(isSoundFence)
  const [stay, avoid] = (['inclusion', 'exclusion'] as const).map(kind => sound.filter(fence => fence.kind === kind))
  const cuts = (from: Position, to: Position): number[] => sound.flatMap(fence => fenceCuts(fence, from, to))
  const out = (at: Position): boolean => (
    bounds.union ? stay!.length > 0 && !stay!.some(fence => inFence(fence, at)) : !stay!.every(fence => inFence(fence, at))
  )

  return [
    ...anyBad(way, cuts, out) ? [{ key: 'fenceOut' }] : [],
    ...anyBad(way, cuts, at => avoid!.some(fence => inFence(fence, at))) ? [{ key: 'fenceIn' }] : [],
  ]
}

/**
 * What is wrong with a way by how far from home it may go: a straight way is farthest at an end.
 *
 * @param way the way
 * @param bounds how far
 * @returns none or one problem
 */
function farWrongs(way: Way, bounds: Bounds): Wrong[] {
  const { home, radius } = bounds
  const far = [home, radius].every(one => one !== null) && way.places.some(at => distanceBetween(home!, at) > radius!)

  return far ? [{ key: 'fenceFar', params: { max: Math.round(radius!) } }] : []
}

/**
 * The box round places.
 *
 * @param places the places
 * @returns its sides: south, west, north and east
 */
function boxOf(places: readonly Position[]): [number, number, number, number] {
  const [lats, lons] = [places.map(({ lat }) => lat), places.map(({ lon }) => lon)]
  // (not Math.min(...all): a zone may have very many corners)
  const least = (all: number[]): number => all.reduce((a, b) => Math.min(a, b), Infinity)
  const most = (all: number[]): number => all.reduce((a, b) => Math.max(a, b), -Infinity)

  return [least(lats), least(lons), most(lats), most(lons)]
}

/**
 * How high a mission goes, at the most: as far as that is not known, as high as it likes.
 *
 * @param plan the mission
 * @param home home's height above the sea (m), or null
 * @returns metres above the sea, and above the ground
 */
function heightsOf(plan: Plan, home: number | null): { sea: number, ground: number } {
  const placed = plan.items.filter(item => placeOf(item))
  const highest = (items: readonly PlanItem[]): number => Math.max(0, ...items.map(item => Number(item.alt)))
  const [absolute, own] = [placed.filter(({ frame }) => frame === 0), placed.filter(({ frame }) => frame !== 0)]

  return {
    sea: home === null ? Infinity : Math.max(highest(absolute), home + highest(own)),
    ground: absolute.length > 0 ? Infinity : highest(own) + UNEVEN_M,
  }
}

/**
 * The zones a mission can be in: those that are near and begin low enough (one that may, as far as that is not known).
 *
 * @param plan the mission
 * @param ways its ways
 * @param bounds the zones, and home
 * @returns the zones
 */
function zonesNear(plan: Plan, ways: readonly Way[], bounds: Bounds): AirZone[] {
  const [south, west, north, east] = boxOf(ways.flatMap(({ places }) => places))
  const { sea, ground } = heightsOf(plan, bounds.home?.alt ?? null)

  return bounds.zones.filter(zone => {
    const [s, w, n, e] = boxOf(zone.points)
    const low = Number(zone.floor ?? 0) <= (zone.sea ? sea : ground)

    return [zone.points.length > 2, s <= north, n >= south, w <= east, e >= west, low].every(Boolean)
  })
}

/**
 * What is wrong with a way by the zones.
 *
 * @param way the way
 * @param zones the zones
 * @returns the problems
 */
function zoneWrongs(way: Way, zones: readonly AirZone[]): Wrong[] {
  return zones
    .filter(({ points }) => anyBad(way, (from, to) => polygonCuts(points, from, to), at => isWithin(points, at)))
    .map(({ name }) => ({ key: 'airspace', params: { zone: name } }))
}

/**
 * What is wrong with an item by how high it may be.
 *
 * @param item the item
 * @param top how high (m above home)
 * @returns none or one problem
 */
function highWrongs(item: PlanItem, top: number | null): Wrong[] {
  const most = top ?? Infinity
  const high = [item.frame === FRAME_ABOVE_HOME, Number(item.alt) > most, isFlyTo(item) || item.command === TAKEOFF]

  return high.every(Boolean) ? [{ key: 'fenceHigh', params: { max: Math.round(most) } }] : []
}

/**
 * Where a mission goes that it should not: every one a warning, since the vehicle takes the mission all the same.
 *
 * @param plan the mission
 * @param bounds where it may be
 * @returns the problems, in the order of the items
 */
export function boundsProblems(plan: Plan, bounds: Bounds): Problem[] {
  const ways = waysOf(plan, bounds)
  const zones = zonesNear(plan, ways, bounds)
  const found = new Map<number, Wrong[]>(plan.items.map(item => [item.id, highWrongs(item, bounds.top)]))
  ways.forEach(way => found.get(way.id)!.push(...fenceWrongs(way, bounds), ...farWrongs(way, bounds), ...zoneWrongs(way, zones)))

  return plan.items.flatMap(({ id }, i) => {
    const once = new Map(found.get(id)!.map(wrong => [JSON.stringify(wrong), wrong]))

    return [...once.values()].map(({ key, params }): Problem => (
      { level: 'warning', itemId: id, key, params: { number: i + 1, ...params } }
    ))
  })
}

/** A place that was flown at. */
export interface FlownPlace extends Position {
  /** Metres above home. */
  alt: number
  /** Metres above the sea. */
  sea: number
}

/** What was wrong with a flight, and where that began. */
export interface FlownWrong extends Wrong {
  /** The place. */
  at: FlownPlace
}

/** How much higher than it may a vehicle is that keeps to that height (m). */
const OVERSHOOT_M = 2

/**
 * What is wrong with a place that was flown to.
 *
 * @param to the place
 * @param from the one before
 * @param bounds where it may be
 * @returns the problems
 */
function placeWrongs(to: FlownPlace, from: FlownPlace, bounds: Bounds): Wrong[] {
  const way = { id: 0, places: [from, to] }
  const most = bounds.top ?? Infinity
  const low = bounds.zones.filter(({ floor = 0, sea }) => floor <= (sea ? to.sea : to.alt + UNEVEN_M))

  return [
    ...fenceWrongs(way, bounds),
    ...farWrongs(way, bounds),
    ...zoneWrongs(way, low),
    ...to.alt > most + OVERSHOOT_M ? [{ key: 'fenceHigh', params: { max: Math.round(most) } }] : [],
  ]
}

/**
 * Where a flight was that it should not have been.
 *
 * @param places where it was, in order
 * @param bounds where it may be
 * @returns each thing that was wrong, once
 */
export function flownWrongs(places: readonly FlownPlace[], bounds: Bounds): FlownWrong[] {
  const [south, west, north, east] = boxOf(places)
  const zones = bounds.zones.filter(({ points }) => {
    const [s, w, n, e] = boxOf(points)

    return [points.length > 2, s <= north, n >= south, w <= east, e >= west].every(Boolean)
  })
  const all = places.flatMap((at, i) => (
    placeWrongs(at, places[Math.max(0, i - 1)]!, { ...bounds, zones }).map(wrong => ({ ...wrong, at }))
  ))

  return [...new Map(all.toReversed().map(wrong => [JSON.stringify([wrong.key, wrong.params]), wrong])).values()].toReversed()
}
