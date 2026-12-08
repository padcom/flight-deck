// Pictures of something that stands: flown round its outline from the top down, looking at it.
import { type Position, distanceBetween, offsetPlace } from './geometry'
import { grownPolygon } from './patterns'
import { bearingBetween } from './route'
import { missionItem, waypointsAt } from './survey'
import type { BareItem } from './wire'

/** How it is flown round. */
export interface Structure {
  /** How far from its walls (m). */
  distance: number
  /** The lowest height above home (m). */
  from: number
  /** The highest (m). */
  to: number
  /** How much lower the next round is (m). */
  step: number
  /** How often the camera takes a picture (m; 0: not at all). */
  trigger: number
  /** Whether the mission begins with a takeoff and ends with a return. */
  takeoff: boolean
}

/** MAV_CMD_CONDITION_YAW, MAV_CMD_DO_SET_CAM_TRIGG_DIST, MAV_CMD_NAV_TAKEOFF and MAV_CMD_NAV_RETURN_TO_LAUNCH. */
const TURN = 115
const TRIGGER = 206
const TAKEOFF = 22
const RETURN = 20

/** How much nearer to a wall than asked for is too near. */
const NEAREST = 0.8

/** How many places of a leg are looked at. */
const LOOKS = 40

/**
 * How far a place is from a wall.
 *
 * @param at the place
 * @param a one end of the wall
 * @param b the other
 * @returns metres
 */
function fromWall(at: Position, a: Position, b: Position): number {
  const length = distanceBetween(a, b)
  const angle = (bearingBetween(a, at) - bearingBetween(a, b)) * Math.PI / 180
  const past = length > 0 ? Math.min(length, Math.max(0, distanceBetween(a, at) * Math.cos(angle))) : 0

  return distanceBetween(at, offsetPlace(a, past, bearingBetween(a, b)))
}

/**
 * The next corner of an outline.
 *
 * @param outline the outline
 * @param i the corner
 * @returns the next
 */
function after(outline: readonly Position[], i: number): Position {
  return outline[(i + 1) % outline.length]!
}

/**
 * The places along a way round.
 *
 * @param round its corners
 * @returns the places
 */
function along(round: readonly Position[]): Position[] {
  return round.flatMap((a, i) => {
    const b = after(round, i)

    return Array.from({ length: LOOKS }, (_, n) => ({
      lat: a.lat + (b.lat - a.lat) * n / LOOKS, lon: a.lon + (b.lon - a.lon) * n / LOOKS,
    }))
  })
}

/**
 * The way round an outline.
 *
 * @param outline the outline
 * @param distance how far from it (m)
 * @returns the corners, or null when that comes too near to a wall
 */
export function roundStructure(outline: readonly Position[], distance: number): Position[] | null {
  const round = grownPolygon(outline, distance)
  const far = (at: Position): boolean => outline.every((a, i) => fromWall(at, a, after(outline, i)) >= distance * NEAREST)

  return round !== null && along(round).every(far) ? round : null
}

/**
 * Whether an outline goes clockwise.
 *
 * @param outline the outline
 * @returns true when it does
 */
function isClockwise(outline: readonly Position[]): boolean {
  const south = outline[0]!.lat

  return outline.reduce((sum, a, i) => {
    const b = after(outline, i)

    return sum + (b.lon - a.lon) * (b.lat + a.lat - 2 * south)
  }, 0) > 0
}

/**
 * A round, looking in.
 *
 * @param round its corners
 * @param alt its height
 * @returns the items
 */
function roundItems(round: readonly Position[], alt: number): BareItem[] {
  const inwards = isClockwise(round) ? 90 : -90
  const corners = waypointsAt(round, alt).flatMap((corner, i) => [
    corner, missionItem(TURN, { p1: Math.round(bearingBetween(round[i]!, after(round, i)) + inwards + 360) % 360 }),
  ])

  return [...corners, ...waypointsAt(round.slice(0, 1), alt)]
}

/**
 * The items that fly round something.
 *
 * @param outline its outline
 * @param structure how
 * @returns the items, or null when that comes too near to a wall
 */
export function structureItems(outline: readonly Position[], structure: Structure): BareItem[] | null {
  const { distance, from, to, step, trigger, takeoff } = structure
  const round = roundStructure(outline, distance)
  if (round === null) {
    return null
  }
  const top = Math.max(from, to)
  const heights = Array.from({ length: Math.floor((top - from) / step) + 1 }, (_, i) => top - i * step)
  const take = (p1: number): BareItem[] => (trigger > 0 ? [missionItem(TRIGGER, { p1, p3: Number(p1 > 0) })] : [])
  const [first, last] = takeoff ? [[missionItem(TAKEOFF, { alt: top })], [missionItem(RETURN, {})]] : [[], []]
  const [corner, ...rounds] = heights.flatMap(alt => roundItems(round, alt))

  // (come to and left at the top: lower, the building may be in the way)
  return [...first, corner!, ...take(trigger), ...rounds, ...take(0), ...waypointsAt(round.slice(0, 1), top), ...last]
}
