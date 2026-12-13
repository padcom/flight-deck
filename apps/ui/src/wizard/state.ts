// What the wizard keeps in this window's storage: what the vehicle is made of, and the steps that are done; and the kind of
// vehicle it is for.
import { type ComputedRef, type Ref, computed } from 'vue'
import { useParams } from '../backend/params'
import { useVehicle } from '../backend/vehicle'
import { injectable } from '../injectable'
import { type SettingsStorage, namesSetting, persisted } from '../settings'
import { type Kind, kindOf, vehicleIs } from './steps'
import { NO_PARTS, type Parts } from './values'

/** The wizard's state. */
export interface WizardState {
  /** What the vehicle is made of. */
  readonly parts: Ref<Parts>
  /** The steps that are done. */
  readonly done: Ref<string[]>
}

/**
 * Reads the parts.
 *
 * @param raw the stored value
 * @returns the parts, or undefined when it is none
 */
function readParts(raw: unknown): Parts | undefined {
  return typeof raw === 'object' && raw !== null ? { ...NO_PARTS, ...raw } : undefined
}

/**
 * The wizard's state.
 *
 * @param storage where it is kept
 * @returns the state
 */
export function createWizard(storage: SettingsStorage): WizardState {
  return {
    parts: persisted<Parts>(storage, 'flight-deck:wizard-parts', { ...NO_PARTS }, readParts),
    done: persisted<string[]>(storage, 'flight-deck:wizard-done', [], namesSetting),
  }
}

/** The wizard's state: what makes and provides it, what injects it, and its key. */
export const [provideWizard, useWizard, WIZARD] = injectable('wizard', createWizard)

/**
 * The kind of vehicle the wizard is for: the connected one's, or the one chosen when none is.
 *
 * @returns it; undefined: the wizard is not for the vehicle connected
 */
export function useKind(): ComputedRef<Kind | undefined> {
  const vehicle = useVehicle()
  const { parts } = useWizard()

  return computed(() => kindOf(vehicle.state.value.heartbeat?.type ?? null, parts.value.vehicle))
}

/**
 * What more the vehicle is, for the steps only some vehicles of its kind have: a QuadPlane when its Q_ENABLE is on, or when
 * the wizard was told it takes off vertically (the first of its steps turns Q_ENABLE on).
 *
 * @returns it
 */
export function useVehicleIs(): ComputedRef<string[]> {
  const params = useParams()
  const { parts } = useWizard()

  return computed(() => vehicleIs(params.facts('Q_ENABLE').vehicle, parts.value.vtol))
}
