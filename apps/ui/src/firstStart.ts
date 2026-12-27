// What is asked as the app starts: to download the parameter definitions, while none are kept on this computer. Once the user has
// said no it is not asked again: the command is in the palette.
import type { InvokeResult } from '@flight-deck/commands'
import { useStorage } from '@vueuse/core'
import type { DefinitionStore } from './backend/definitions'
import type { SettingsStorage } from './settings'

/** Where it is kept that the user said no. */
const DECLINED_KEY = 'flight-deck:definitions-declined'

/** What the question needs. */
export interface FirstStart {
  /** The definitions. */
  definitions: DefinitionStore
  /** Where the answer is kept. */
  storage: SettingsStorage
  /** Whether the user is asked nothing else. */
  free(): boolean
  /** Opens the dialog. */
  ask(): Promise<InvokeResult>
}

/**
 * Whether the page was opened to be asked nothing (`first=no`: the tests).
 *
 * @param search the page's query
 * @returns true when it was
 */
export const quietStart = (search: string): boolean => new URLSearchParams(search).get('first') === 'no'

/**
 * Whether the dialog is to be opened now.
 *
 * @param start what the question needs
 * @param start.definitions the definitions
 * @param start.free whether the user is asked nothing else
 * @returns true when no definitions are kept, and nothing else is asked
 */
async function wanted({ definitions, free }: FirstStart): Promise<boolean> {
  if (!await definitions.missing()) {
    return false
  }
  // The dialog waits for the versions: known before, it can't open over one the user opened meanwhile.
  await definitions.versions()

  return free()
}

/**
 * Asks to download the definitions, when there are none and the user has not said no.
 *
 * @param start what the question needs
 */
export async function askForDefinitions(start: FirstStart): Promise<void> {
  const declined = useStorage(DECLINED_KEY, false, start.storage)
  if (declined.value || !await wanted(start)) {
    return
  }
  const result = await start.ask()
  // (an asking command that is cancelled gives nothing)
  declined.value = result.status === 'done' && result.value === null
}
