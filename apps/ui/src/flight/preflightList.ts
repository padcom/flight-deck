// The user's own checks before a flight: the list (kept in this window's storage) and which are ticked (for this flight only).
import { type InjectionKey, type Ref, inject, ref } from 'vue'
import { type SettingsStorage, namesSetting, persisted } from '../settings'

/** The user's checks. */
export interface PreflightList {
  /** The checks, in order. */
  readonly names: Ref<string[]>
  /** Those that are ticked. */
  readonly ticked: Ref<string[]>
}

/** The checks' place in the storage. */
const KEY = 'flight-deck:preflight'

/** Where they are provided. */
export const PREFLIGHT: InjectionKey<PreflightList> = Symbol('preflight')

/**
 * The user's checks.
 *
 * @param storage where they are kept
 * @param first those there are until the user changes them
 * @returns the checks
 */
export function createPreflightList(storage: SettingsStorage, first: string[]): PreflightList {
  return { names: persisted(storage, KEY, first, namesSetting), ticked: ref([]) }
}

/**
 * The user's checks, as the app provided them.
 *
 * @returns the checks
 */
export function usePreflight(): PreflightList {
  return inject(PREFLIGHT, () => ({ names: ref([]), ticked: ref([]) }), true)
}
