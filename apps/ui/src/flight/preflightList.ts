// The user's own checks before a flight: the list (kept in this window's storage) and which are ticked (for this flight only).
import { injectable } from '../injectable'
import { type Ref, ref } from 'vue'
import { type Condition, isCondition } from './conditions'
import { type SettingsStorage, namesSetting, persisted } from '../settings'

/** The user's checks. */
export interface PreflightList {
  /** The checks, in order. */
  readonly names: Ref<string[]>
  /** Those of a value of the vehicle's, or of a parameter (named `param:` and its name). */
  readonly values: Ref<Condition[]>
  /** Those that are ticked. */
  readonly ticked: Ref<string[]>
}

/** The checks' place in the storage. */
const KEY = 'flight-deck:preflight'

/**
 * The user's checks.
 *
 * @param storage where they are kept
 * @param first those there are until the user changes them
 * @returns the checks
 */
export function createPreflightList(storage: SettingsStorage, first: string[]): PreflightList {
  return {
    names: persisted(storage, KEY, first, namesSetting), ticked: ref([]),
    values: persisted<Condition[]>(storage, `${KEY}-values`, [], raw => (
      Array.isArray(raw) && raw.every(isCondition) ? raw : undefined
    )),
  }
}

/** The user's checks (none where none were provided): what makes and provides it, what injects it, and its key. */
export const [providePreflight, usePreflight, PREFLIGHT] = injectable(
  'checks', createPreflightList, (): PreflightList => ({ names: ref([]), ticked: ref([]), values: ref([]) }),
)
