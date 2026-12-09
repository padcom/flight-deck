// What the wizard keeps in this window's storage: what the vehicle is made of, and the steps that are done.
import type { Ref } from 'vue'
import { injectable } from '../injectable'
import { type SettingsStorage, namesSetting, persisted } from '../settings'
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
