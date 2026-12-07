// The values of the Tuning view over time.
import type { VehicleState } from '@flight-deck/contract'
import type { QuickField } from './fields'

/** The times (s), and the values of each graph at them. */
export type Series = [times: number[], ...values: (number | null)[][]]

/**
 * Values over time, with those of another time.
 *
 * @param series the values so far
 * @param values the values now
 * @param time when that is (s)
 * @param keep how long values are kept (s)
 * @returns the values
 */
export function withValues(series: Series, values: readonly (number | null)[], time: number, keep: number): Series {
  const from = Math.max(0, series[0].findIndex(one => one >= time - keep))
  const columns = values.map((value, i) => [...(series[i + 1] ?? []).slice(from), value])

  return [[...series[0].slice(from), time], ...columns]
}

/**
 * Adds the values of a moment, and forgets those that are too old.
 *
 * @param series the values before
 * @param fields what is drawn
 * @param now the vehicle, the time (s), and how long values are kept (s)
 * @param now.state the vehicle
 * @param now.time the time
 * @param now.keep how long
 * @returns the values
 */
export function withMoment(
  series: Series, fields: readonly QuickField[], now: { state: VehicleState, time: number, keep: number },
): Series {
  return withValues(series, fields.map(field => field.read(now.state) ?? null), now.time, now.keep)
}
