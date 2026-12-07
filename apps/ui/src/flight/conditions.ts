// Conditions on the vehicle's values: what the user's own warnings and checks before a flight are made of.
import type { VehicleState } from '@flight-deck/contract'
import { quickField } from './fields'

/** How a value may be, compared with a limit. */
export const SIDES = ['over', 'under', 'equal', 'different'] as const

/** How a value is compared. */
export type Side = typeof SIDES[number]

/** A condition. */
export interface Condition {
  /** The value's name. */
  field: string
  /** How it is compared. */
  side: Side
  /** What with. */
  limit: number
}

const MEETS: Readonly<Record<Side, (value: number, limit: number) => boolean>> = {
  over: (value, limit) => value > limit,
  under: (value, limit) => value < limit,
  equal: (value, limit) => Math.abs(value - limit) < 1e-6,
  different: (value, limit) => Math.abs(value - limit) >= 1e-6,
}

/**
 * Whether something is a condition.
 *
 * @param one the thing
 * @returns true when it is
 */
export function isCondition(one: unknown): one is Condition {
  const { field, side, limit } = Object(one) as Record<string, unknown>

  return [typeof field === 'string', SIDES.includes(side as Side), Number.isFinite(limit)].every(Boolean)
}

/**
 * Whether a number is as it is said.
 *
 * @param value the number (a value that is not known meets nothing)
 * @param side how it is compared
 * @param limit what with
 * @returns true when it is
 */
export function meets(value: number | null | undefined, side: Side, limit: number): boolean {
  return typeof value === 'number' && MEETS[side](value, limit)
}

/**
 * Whether a condition holds.
 *
 * @param condition the condition
 * @param state the vehicle
 * @returns true when it does
 */
export function holds(condition: Condition, state: VehicleState): boolean {
  return meets(quickField(condition.field)?.read(state), condition.side, condition.limit)
}
