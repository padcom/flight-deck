// The user's own warnings (Mission Planner's Warning Manager): what is said when a value of the vehicle's is beyond
// a limit.
import { injectable } from '../injectable'
import type { VehicleState } from '@flight-deck/contract'
import { type Ref } from 'vue'
import { type SettingsStorage, persisted } from '../settings'
import { type Condition, holds, isCondition } from './conditions'

/** How warnings look. */
export const TONES = ['error', 'warning', 'info'] as const

/** A warning. */
export interface Warning extends Condition {
  /** What is said. */
  text: string
  /** What must be so as well. */
  and?: Condition
  /** How often it is said again while it is so (s; 0: once). */
  repeat?: number
  /** How it looks (an error, unless it is said). */
  tone?: typeof TONES[number]
}

/**
 * Whether something is a warning.
 *
 * @param one the thing
 * @returns true when it is
 */
function isWarning(one: unknown): one is Warning {
  const { text, and } = Object(one) as Record<string, unknown>

  return isCondition(one) && typeof text === 'string' && (and === undefined || isCondition(and))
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
 * Whether what a warning warns of is so.
 *
 * @param warning the warning
 * @param state the vehicle
 * @returns true when it is
 */
function isSo(warning: Warning, state: VehicleState): boolean {
  return holds(warning, state) && (warning.and === undefined || holds(warning.and, state))
}

/**
 * Whether a warning is due.
 *
 * @param warning the warning, which is so
 * @param said when it was said last, if it is so since
 * @param now the time now (ms)
 * @returns true when it is
 */
function isDue(warning: Warning, said: number | undefined, now: number): boolean {
  const { repeat = 0 } = warning

  return said === undefined || (repeat > 0 && now - said >= repeat * 1000)
}

/**
 * Follows the warnings: each is said once when it becomes so, and again only after it has not been, or as often as it says.
 *
 * @param say says one
 * @returns takes the vehicle's state, and the time
 */
export function warner(
  say: (warning: Warning) => void,
): (warnings: readonly Warning[], state: VehicleState, now?: number) => void {
  let before = new Map<string, number>()

  return (warnings, state, now = Date.now()) => {
    const so = warnings.filter(one => isSo(one, state)).map(warning => ({ warning, key: JSON.stringify(warning) }))
    const due = so.filter(({ warning, key }) => isDue(warning, before.get(key), now))
    due.forEach(({ warning }) => say(warning))
    before = new Map(so.map(one => [one.key, due.includes(one) ? now : before.get(one.key)!]))
  }
}

/** The warnings: what makes and provides it, what injects it, and its key. */
export const [provideWarnings, useWarnings, WARNINGS] = injectable('warnings', createWarnings)
