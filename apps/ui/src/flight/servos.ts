// What the Servo view keeps of the outputs and the relays, in this window's storage: their names, and how far each output goes.
import type { Ref } from 'vue'
import { type SettingReader, type SettingsStorage, persisted } from '../settings'

/** What is kept of an output or a relay. */
export interface Kept {
  /** Its name ('' for its number's). */
  name: string
  /** Where it is when it is low (µs). */
  low: number
  /** Where it is when it is high (µs). */
  high: number
}

/** One of which nothing was kept. */
const PLAIN: Kept = { name: '', low: 1100, high: 1900 }

/** What is kept of all: of an output by `servo5`, of a relay by `relay0`. */
export type KeptAll = Readonly<Record<string, Kept>>

/**
 * Whether something is what is kept of one.
 *
 * @param one the thing
 * @returns true when it is
 */
function isKept(one: unknown): one is Kept {
  const { name, low, high } = Object(one) as Record<string, unknown>

  return [typeof name === 'string', Number.isInteger(low), Number.isInteger(high)].every(Boolean)
}

/**
 * Reads what was kept.
 *
 * @param raw what it was
 * @returns it, if it can be read
 */
const readAll: SettingReader<KeptAll> = raw => (Object.values(Object(raw) as object).every(isKept) ? raw as KeptAll : undefined)

/**
 * What is kept of the outputs and the relays.
 *
 * @param storage the storage
 * @returns it
 */
export function keptServos(storage: SettingsStorage): Ref<KeptAll> {
  return persisted<KeptAll>(storage, 'flight-deck:servos', {}, readAll)
}

/**
 * What is kept of one.
 *
 * @param all what is kept of all
 * @param id which
 * @returns it
 */
export function servoOf(all: KeptAll, id: string): Kept {
  return all[id] ?? PLAIN
}
