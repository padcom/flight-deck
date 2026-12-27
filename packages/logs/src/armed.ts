// What the checks of a whole log share: what they find, a table's values, and when the vehicle was armed.
import { type Log, columnOf } from './table'

/** What is found: the number, and where it is too great and much too great. */
export interface Found {
  /** The number. */
  value: number
  /** Where it is too great. */
  warning: number
  /** Where it is much too great. */
  bad: number
  /** Whether a lower number is worse (a voltage), not a greater one. */
  lower?: boolean
}

/** When something began and ended (µs). */
export type Span = readonly [from: number, to: number]

/** The bit of POWR's Safety that says the vehicle is armed (AP_Logger::Write_Power). */
const SAFETY_ARMED = 4

/**
 * The values of a column.
 *
 * @param log the log
 * @param table its table
 * @param name its name
 * @returns the values; none when it isn't there
 */
export function valuesOf(log: Log, table: string, name: string): Float64Array {
  return columnOf(log, table, name)?.column.values ?? new Float64Array(0)
}

/**
 * Opens a time the vehicle was armed, or closes the one open.
 *
 * @param windows the times so far
 * @param open whether the last is open
 * @param time when it changed (µs)
 */
function toggle(windows: [number, number][], open: boolean, time: number): void {
  if (open) {
    windows.at(-1)![1] = time
  } else {
    windows.push([time, Infinity])
  }
}

/**
 * The times between arming and disarming.
 *
 * @param states whether the vehicle was armed, at each time
 * @param times the times (µs)
 * @param before whether it was armed before the first of them
 * @returns when each time it was armed began and ended
 */
function spansOf(states: readonly boolean[], times: Float64Array, before: boolean): Span[] {
  const windows: [number, number][] = before ? [[-Infinity, Infinity]] : []

  states.forEach((state, i) => {
    const open = windows.at(-1)?.[1] === Infinity
    if (state !== open) {
      toggle(windows, open, times[i]!)
    }
  })

  return windows
}

/**
 * When the vehicle was armed: from each arming to the disarming after it. A log whose first ARM row is a disarming began armed;
 * one that ends armed is armed to its end. A log without ARM rows has it from POWR's Safety (AMC 5f9fee39).
 *
 * @param log the log
 * @returns when each time it was armed began and ended; none when the log does not say
 */
export function armedTimes(log: Log): Span[] {
  const arms = Array.from(valuesOf(log, 'ARM', 'ArmState'), state => state !== 0)
  if (arms.length > 0) {
    return spansOf(arms, valuesOf(log, 'ARM', 'TimeUS'), !arms[0]!)
  }

  const powered = Array.from(valuesOf(log, 'POWR', 'Safety'), safety => (safety & SAFETY_ARMED) !== 0)

  return spansOf(powered, valuesOf(log, 'POWR', 'TimeUS'), powered[0] === true)
}

/**
 * When the vehicle was first armed.
 *
 * @param log the log
 * @returns the time (µs): Infinity when it never was, -Infinity when the log does not say, or began armed
 */
export function firstArming(log: Log): number {
  const said = valuesOf(log, 'ARM', 'ArmState').length + valuesOf(log, 'POWR', 'Safety').length > 0

  return said ? armedTimes(log)[0]?.[0] ?? Infinity : -Infinity
}

/**
 * Whether a time is in one of several.
 *
 * @param spans the several
 * @param time the time (µs)
 * @returns true when it is
 */
export const within = (spans: readonly Span[], time: number): boolean => spans.some(([from, to]) => time >= from && time <= to)
