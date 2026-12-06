// What the parameter list's status line says, from plain values (no DOM), from Drone Configurator's lib/params/paramList.ts
// (MIT).
import type { Translate } from './paramWords'

/** How the download of the list stands: not asked for, on its way, failed, or how it ended. */
export type ListState = 'none' | 'loading' | 'failed' | 'complete' | 'incomplete'

/** The messages for a list that is not there: not asked for yet, on its way, or failed. */
const NO_LIST: Record<'none' | 'loading' | 'failed', string> = {
  none: 'forms.params.status.none',
  loading: 'forms.params.status.loading',
  failed: 'forms.params.status.failed',
}

/** What the list's status line is made from. */
export interface ListCounts {
  /** `loading`, or how the last download ended. */
  list: ListState
  /** How many parameters there are. */
  total: number
  /** The indexes that never arrived. */
  missing: readonly number[]
  /** How many are shown. */
  shown: number
}

/**
 * How the parameter list stands.
 *
 * @param counts the state of the download and the counts
 * @param translate looks up a message
 * @returns the sentence for the list's status line
 */
export function listStatusText(counts: ListCounts, translate: Translate): string {
  const { list, total, missing, shown } = counts
  if (list === 'incomplete') {
    return translate('forms.params.status.incomplete', { total, missing: missing.length, indexes: missing.join(', ') })
  }
  if (list === 'complete') {
    const all = shown === total

    return all ? translate('forms.params.status.all', { count: total }) : translate('forms.params.status.some', { shown, total })
  }

  return translate(NO_LIST[list])
}
