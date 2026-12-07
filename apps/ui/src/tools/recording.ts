// What the sensors say, recorded while it is looked at, as a table for other programs.
import type { HeardMessage } from '@flight-deck/contract'
import { CLIPPING, EKF, RAW } from './sensors'

/** What was said at one time. */
export interface Moment {
  /** When (ms since 1970). */
  time: number
  /** Each value, by its message and field. */
  values: Readonly<Record<string, string>>
}

/** The messages that are recorded. */
const RECORDED = new Set([...RAW, EKF.message, CLIPPING.message])

/**
 * What the sensors say now.
 *
 * @param messages the messages of the link
 * @returns it
 */
export function momentOf(messages: readonly HeardMessage[]): Moment {
  const told = messages.filter(({ name, sent }) => RECORDED.has(name) && !sent)
  const values = told.flatMap(({ name, fields }) => fields.map(([field, value]) => [`${name}.${field}`, value] as const))

  return { time: Date.now(), values: Object.fromEntries(values) }
}

/**
 * A recording as a table.
 *
 * @param moments the recording
 * @returns the CSV
 */
export function recordingCsv(moments: readonly Moment[]): string {
  const names = [...new Set(moments.flatMap(({ values }) => Object.keys(values)))]
  const rows = moments.map(({ time, values }) => [new Date(time).toISOString(), ...names.map(name => values[name] ?? '')])

  return [['time', ...names], ...rows].map(row => `${row.join(',')}\n`).join('')
}
