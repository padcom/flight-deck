// How far along its mission the vehicle is.
import { type PlanItem, distanceBetween, placeOf } from '@flight-deck/mission'

/** How far along. */
export interface Progress {
  /** How far it has flown (m). */
  done: number
  /** How far the mission goes (m). */
  total: number
}

/**
 * How far along its mission a vehicle is.
 *
 * @param items the mission's items
 * @param current the number of the item it flies to, from 1
 * @param left how far that is (m)
 * @returns how far; null for a mission that goes nowhere
 */
export function progressOf(items: readonly PlanItem[], current: number, left: number): Progress | null {
  const stops = items.flatMap((item, i) => {
    const place = placeOf(item)

    return place === null ? [] : [{ place, number: i + 1 }]
  })
  const legs = stops.map(({ place }, i) => (i === 0 ? 0 : distanceBetween(stops[i - 1]!.place, place)))
  const sum = (to: number): number => legs.slice(0, to).reduce((all, leg) => all + leg, 0)
  const total = sum(legs.length)
  const next = stops.findIndex(({ number }) => number >= current)

  return total === 0 ? null : { done: next < 0 ? total : Math.max(sum(next), sum(next + 1) - left), total }
}
