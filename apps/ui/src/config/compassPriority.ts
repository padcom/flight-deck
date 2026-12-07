// The order the compasses are used in (COMPASS_PRIOn_ID: the device of the first, second and third). Pure.
import { type DeviceId, deviceOf } from './deviceIds'

/** A compass of the order. */
export interface PriorityRow extends DeviceId {
  /** Whether the vehicle found it. */
  found: boolean
}

/** The parameters of the order. */
export const PRIORITIES = ['COMPASS_PRIO1_ID', 'COMPASS_PRIO2_ID', 'COMPASS_PRIO3_ID'] as const

/** The parameters of the compasses found. */
const FOUND = ['COMPASS_DEV_ID', ...[2, 3, 4, 5, 6, 7, 8].map(n => `COMPASS_DEV_ID${n}`), 'COMPASS1_DEV_ID']

/**
 * The compasses in their order, then those found that are not in it.
 *
 * @param value a parameter's value, as it will be
 * @returns the compasses, and how many of them are in the order
 */
export function priorityRows(value: (name: string) => number | undefined): { rows: PriorityRow[], placed: number } {
  const ids = (names: readonly string[]): number[] => names.map(name => value(name) ?? 0).filter(id => id !== 0)
  const [order, found] = [ids(PRIORITIES), [...new Set(ids(FOUND))]]
  const all = [...order, ...found.filter(id => !order.includes(id))]

  return { rows: all.map(id => ({ ...deviceOf('COMPASS', id), found: found.includes(id) })), placed: order.length }
}

/**
 * The order with a compass moved.
 *
 * @param ids the devices in their order
 * @param id the device
 * @param to its new place, from 0; -1 takes it out
 * @returns a value for each of the parameters
 */
export function moved(ids: readonly number[], id: number, to: number): number[] {
  const others = ids.filter(one => one !== id)
  const next = to < 0 ? others : [...others.slice(0, to), id, ...others.slice(to)]

  return PRIORITIES.map((_, i) => next[i] ?? 0)
}
