// What is asked as the app starts: to download the parameter definitions, while none are kept on this computer. There is no
// saying no to it; only a download that fails lets the user go on without them (there may be no internet), until the next start.
import type { InvokeResult } from '@flight-deck/commands'
import type { DefinitionStore } from './backend/definitions'

/** What the question needs. */
export interface FirstStart {
  /** The definitions. */
  definitions: DefinitionStore
  /** Waits until the user is asked nothing else. */
  free(): Promise<unknown>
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
 * Opens the dialog once nothing else is asked.
 *
 * @param start what the question needs
 * @returns whether it was closed without an answer (Escape, or another dialog in its place)
 */
async function closed(start: FirstStart): Promise<boolean> {
  // The dialog waits for the versions: known before, it can't open over one the user opened meanwhile.
  await start.definitions.versions()
  await start.free()
  const result = await start.ask()

  // (an asking command that is cancelled gives nothing)
  return result.status === 'done' && result.value === null
}

/**
 * Has the user download the definitions when there are none: the dialog comes back until it is answered.
 *
 * @param start what the question needs
 */
export async function askForDefinitions(start: FirstStart): Promise<void> {
  if (await start.definitions.missing() && await closed(start)) {
    await askForDefinitions(start)
  }
}
