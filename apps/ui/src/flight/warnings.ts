// The user's own warnings (Mission Planner's Warning Manager): what is said when a value of the vehicle's goes over or
// under a limit.
import { injectable } from '../injectable'
import type { VehicleState } from '@flight-deck/contract'
import { type Ref } from 'vue'
import { type SettingsStorage, persisted } from '../settings'
import { QUICK_FIELDS } from './fields'

/** Over or under. */
export const SIDES = ['over', 'under'] as const

/** A warning. */
export interface Warning {
  /** The value's name. */
  field: string
  /** Whether it is too much or too little. */
  side: typeof SIDES[number]
  /** The limit. */
  limit: number
  /** What is said. */
  text: string
}

/**
 * Whether something is a warning.
 *
 * @param one the thing
 * @returns true when it is
 */
function isWarning(one: unknown): one is Warning {
  const { field, side, limit, text } = Object(one) as Record<string, unknown>
  const right = [typeof field === 'string', SIDES.includes(side as 'over'), Number.isFinite(limit), typeof text === 'string']

  return right.every(Boolean)
}

/**
 * The warnings kept in the storage.
 *
 * @param storage the storage
 * @returns the warnings
 */
export function createWarnings(storage: SettingsStorage): Ref<Warning[]> {
  return persisted<Warning[]>(storage, 'flight-deck:warnings', [], raw => (
    Array.isArray(raw) && raw.every(isWarning) ? raw : undefined
  ))
}

/**
 * Whether a value is beyond a warning's limit.
 *
 * @param warning the warning
 * @param state the vehicle
 * @returns true when it is
 */
export function holds(warning: Warning, state: VehicleState): boolean {
  const value = QUICK_FIELDS.find(({ id }) => id === warning.field)?.read(state) ?? Number.NaN

  return warning.side === 'over' ? value > warning.limit : value < warning.limit
}

/**
 * Follows the warnings: each is said once when its value goes beyond the limit, and again only after it has come back.
 *
 * @param say says one
 * @returns takes the vehicle's state
 */
export function warner(say: (warning: Warning) => void): (warnings: readonly Warning[], state: VehicleState) => void {
  let before = new Set<string>()

  return (warnings, state) => {
    const now = warnings.filter(warning => holds(warning, state))
    const keys = now.map(warning => JSON.stringify(warning))
    now.filter((_, i) => !before.has(keys[i]!)).forEach(say)
    before = new Set(keys)
  }
}

/** The warnings: what makes and provides it, what injects it, and its key. */
export const [provideWarnings, useWarnings, WARNINGS] = injectable('warnings', createWarnings)
