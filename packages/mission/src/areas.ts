// What goes with a mission besides its items: the fences (polygons and circles to stay in or out of), the rally points, and the
// polygon a survey is made of. Plain data that is never changed in place, and the fences and rally points as the vehicle has them
// (mission items of their own kinds: MAV_MISSION_TYPE_FENCE and _RALLY).
import type { Position } from './geometry'
import { FRAME_ABOVE_HOME, FRAME_ABSOLUTE } from './model'
import type { WireItem } from './wire'

/** Whether a fence is to stay in or out of. */
export type FenceKind = 'inclusion' | 'exclusion'

/** A fence that is a polygon. */
export interface PolygonFence {
  /** What it is. */
  shape: 'polygon'
  /** In or out. */
  kind: FenceKind
  /** Its corners in order (the last is joined to the first). */
  points: readonly Position[]
}

/** A fence that is a circle. */
export interface CircleFence {
  /** What it is. */
  shape: 'circle'
  /** In or out. */
  kind: FenceKind
  /** Its centre. */
  centre: Position
  /** Its radius (m). */
  radius: number
}

/** A fence. */
export type Fence = PolygonFence | CircleFence

/** A rally point: a place to return to instead of home. */
export interface RallyPoint extends Position {
  /** The altitude to return at (m above home). */
  alt: number
}

/** The fences, the rally points and the polygon. */
export interface Areas {
  /** The fences. */
  fences: readonly Fence[]
  /** Where a plane that broke a fence goes, when it is set. */
  returnPoint: Position | null
  /** The rally points. */
  rally: readonly RallyPoint[]
  /** The corners of the polygon a survey is made of. */
  polygon: readonly Position[]
}

/** Nothing. */
export const NO_AREAS: Areas = { fences: [], returnPoint: null, rally: [], polygon: [] }

/** MAV_CMD_NAV_FENCE_RETURN_POINT. */
const RETURN_POINT = 5000

/** MAV_CMD_NAV_FENCE_POLYGON_VERTEX_INCLUSION and _EXCLUSION. */
const VERTEX: Readonly<Record<FenceKind, number>> = { inclusion: 5001, exclusion: 5002 }

/** MAV_CMD_NAV_FENCE_CIRCLE_INCLUSION and _EXCLUSION. */
const CIRCLE: Readonly<Record<FenceKind, number>> = { inclusion: 5003, exclusion: 5004 }

/** MAV_CMD_NAV_RALLY_POINT. */
const RALLY = 5100

/** The kinds of fence. */
const KINDS: readonly FenceKind[] = ['inclusion', 'exclusion']

/**
 * An item that is a place.
 *
 * @param command its command
 * @param at the place
 * @param p1 its first parameter
 * @returns the item
 */
function placeItem(command: number, at: Position, p1 = 0): WireItem {
  const [x, y] = [at.lat, at.lon].map(degrees => Math.round(degrees * 1e7))

  return { command, frame: FRAME_ABSOLUTE, p1, p2: 0, p3: 0, p4: 0, x: x!, y: y!, z: 0, autocontinue: true }
}

/**
 * The place of an item.
 *
 * @param item the item
 * @returns the place
 */
function placeOfWire(item: WireItem): Position {
  return { lat: item.x / 1e7, lon: item.y / 1e7 }
}

/**
 * A fence as the vehicle takes it.
 *
 * @param fence the fence
 * @returns its items
 */
function fenceItems(fence: Fence): WireItem[] {
  return fence.shape === 'circle'
    ? [placeItem(CIRCLE[fence.kind], fence.centre, fence.radius)]
    : fence.points.map(point => placeItem(VERTEX[fence.kind], point, fence.points.length))
}

/**
 * The fences as the vehicle takes them.
 *
 * @param areas the fences and the return point
 * @returns the items
 */
export function fencesToWire(areas: Pick<Areas, 'fences' | 'returnPoint'>): WireItem[] {
  const back = areas.returnPoint === null ? [] : [placeItem(RETURN_POINT, areas.returnPoint)]

  return [...back, ...areas.fences.flatMap(fenceItems)]
}

/**
 * The polygon that begins at an item: as many corners as it says, that are there.
 *
 * @param items the items
 * @param at the item
 * @param kind in or out
 * @returns the fence and how many items it is made of
 */
function polygonAt(items: readonly WireItem[], at: number, kind: FenceKind): { fence: Fence, items: number } {
  const { command, p1 } = items[at]!
  const own = items.slice(at, at + Math.max(1, p1 ?? 1))
  const end = own.findIndex(item => item.command !== command)
  const points = (end < 0 ? own : own.slice(0, end)).map(placeOfWire)

  return { items: points.length, fence: { shape: 'polygon', kind, points } }
}

/**
 * The fence an item is, or begins.
 *
 * @param items the items
 * @param at the item
 * @returns the fence and how many items it is made of, or null for an item that is no fence
 */
function fenceAt(items: readonly WireItem[], at: number): { fence: Fence, items: number } | null {
  const item = items[at]!
  const circle = KINDS.find(kind => CIRCLE[kind] === item.command)
  if (circle !== undefined) {
    return { items: 1, fence: { shape: 'circle', kind: circle, centre: placeOfWire(item), radius: item.p1 ?? 0 } }
  }
  const kind = KINDS.find(one => VERTEX[one] === item.command)

  return kind === undefined ? null : polygonAt(items, at, kind)
}

/**
 * The fences among items.
 *
 * @param items the items
 * @returns the fences
 */
function fencesIn(items: readonly WireItem[]): Fence[] {
  const fences: Fence[] = []
  // (the items a fence is made of are passed over with it)
  let next = 0
  items.forEach((_, at) => {
    const found = at < next ? null : fenceAt(items, at)
    if (found !== null) {
      fences.push(found.fence)
      next = at + found.items
    }
  })

  return fences
}

/**
 * The fences read from the vehicle.
 *
 * @param items the vehicle's items
 * @returns the fences and the return point
 */
export function fencesFromWire(items: readonly WireItem[]): Pick<Areas, 'fences' | 'returnPoint'> {
  const fences = fencesIn(items)
  const back = items.find(item => item.command === RETURN_POINT)

  return { fences, returnPoint: back === undefined ? null : placeOfWire(back) }
}

/**
 * The rally points as the vehicle takes them.
 *
 * @param rally the rally points
 * @returns the items
 */
export function rallyToWire(rally: readonly RallyPoint[]): WireItem[] {
  return rally.map(point => ({ ...placeItem(RALLY, point), frame: FRAME_ABOVE_HOME, z: point.alt }))
}

/**
 * The rally points read from the vehicle.
 *
 * @param items the vehicle's items
 * @returns the rally points
 */
export function rallyFromWire(items: readonly WireItem[]): RallyPoint[] {
  return items.filter(item => item.command === RALLY).map(item => ({ ...placeOfWire(item), alt: item.z }))
}

/**
 * Whether a fence can be written: a polygon has three corners, a circle a radius.
 *
 * @param fence the fence
 * @returns true when it can
 */
export function isSoundFence(fence: Fence): boolean {
  return fence.shape === 'circle' ? fence.radius > 0 : fence.points.length >= 3
}
