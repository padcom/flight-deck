// Items taken elsewhere, and turned; and items put in the place of others.
import { definitionOf } from './catalog'
import { type Position, distanceBetween, offsetPlace } from './geometry'
import type { PlanItem } from './model'
import { bearingBetween } from './route'
import type { BareItem } from './wire'

/** MAV_CMD_CONDITION_YAW and MAV_CMD_DO_JUMP. */
const YAW = 115
const JUMP = 177

/** How a mission is moved: what was round a place is round another, turned. */
export interface Shift {
  /** The place. */
  from: Position
  /** The other. */
  to: Position
  /** How far it is turned clockwise (degrees). */
  turn: number
}

/**
 * The place an item has, flown to or not.
 *
 * @param item the item
 * @returns the place, or null
 */
export function anyPlaceOf(item: PlanItem): Position | null {
  const { lat, lon } = item
  const set = [lat, lon].every(Boolean) && definitionOf(item.command).place !== 'none'

  return set ? { lat: lat!, lon: lon! } : null
}

/**
 * The middle of places.
 *
 * @param places the places, one at least
 * @returns the middle of the box round them
 */
export function middleOf(places: readonly Position[]): Position {
  const middle = (all: number[]): number => (Math.min(...all) + Math.max(...all)) / 2

  return { lat: middle(places.map(({ lat }) => lat)), lon: middle(places.map(({ lon }) => lon)) }
}

/**
 * Where a place goes.
 *
 * @param at the place
 * @param shift how it is moved
 * @returns the place, as the vehicle keeps it
 */
export function shiftedPlace(at: Position, shift: Shift): Position {
  const { lat, lon } = offsetPlace(shift.to, distanceBetween(shift.from, at), bearingBetween(shift.from, at) + shift.turn)

  return { lat: Math.round(lat * 1e7) / 1e7, lon: Math.round(lon * 1e7) / 1e7 }
}

/**
 * What changes of an item that is moved.
 *
 * @param item the item
 * @param shift how it is moved
 * @returns what changes, or null for nothing
 */
export function shiftedItem(item: PlanItem, shift: Shift): Partial<PlanItem> | null {
  const at = anyPlaceOf(item)
  if (at !== null) {
    return shiftedPlace(at, shift)
  }
  const turns = [item.command === YAW, item.p4 === 0].every(Boolean)

  return turns ? { p1: (Number(item.p1) + shift.turn + 360) % 360 } : null
}

/**
 * A mission with a pattern's items made anew (at its end, when it has none yet); jumps go on going where they went.
 *
 * @param items the mission
 * @param pattern the pattern
 * @param made its new items
 * @returns the mission
 */
export function withPattern(items: readonly PlanItem[], pattern: number, made: readonly BareItem[]): BareItem[] {
  const kept = items.filter(item => item.pattern !== pattern)
  const found = items.findIndex(item => item.pattern === pattern)
  const at = found < 0 ? items.length : found
  const target = (number: number): number => {
    const to = items[number - 1]
    const index = to === undefined ? -1 : kept.indexOf(to)

    return index < 0 ? at + 1 : index + 1 + (index >= at ? made.length : 0)
  }
  const moved = kept.map(item => (item.command === JUMP && Number(item.p1) > 0 ? { ...item, p1: target(item.p1!) } : item))

  return moved.toSpliced(at, 0, ...made.map(item => ({ ...item, id: 0, pattern })))
}
