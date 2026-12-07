// The values of the Tuning view over time.
import type { VehicleState } from '@flight-deck/contract'
import type { QuickField } from './fields'

/** The times (s), and the values of each graph at them. */
export type Series = [times: number[], ...values: (number | null)[][]]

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
  const from = Math.max(0, series[0].findIndex(time => time >= now.time - now.keep))
  const columns = fields.map((field, i) => [...(series[i + 1] ?? []).slice(from), field.read(now.state) ?? null])

  return [[...series[0].slice(from), now.time], ...columns]
}
