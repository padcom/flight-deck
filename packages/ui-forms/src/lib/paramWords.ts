// The words of what @flight-deck/param-metadata says in codes about the parameter list, files and snapshots: why a value is not
// written, what the metadata finds unusual, the notes of a file, why a text is not a file, a snapshot of another vehicle. From
// Drone Configurator's messages (MIT), under `forms.`.
import type { ChangeProblem, FileNote, MetaWarning, OtherVehicle, SnapshotProblem } from '@flight-deck/param-metadata'
import { numberText } from '@flight-deck/param-metadata'

/** Looks up a message (vue-i18n's `t`). */
export type Translate = (key: string, named?: Record<string, unknown>) => string

/**
 * Why a value is not written, in words.
 *
 * @param problem the problem
 * @param t looks up a message
 * @returns the words
 */
export function problemText(problem: ChangeProblem, t: Translate): string {
  return t(`forms.problem.${problem.code}`, { ...problem })
}

/**
 * The text of a number in a warning, or the open end of a range.
 *
 * @param limit the limit, if any
 * @returns the text
 */
const limitText = (limit: number | undefined): string => (limit === undefined ? '…' : numberText(limit))

/**
 * What the metadata finds unusual about a value, in words.
 *
 * @param warning the warning
 * @param t looks up a message
 * @returns the words
 */
export function warningText(warning: MetaWarning, t: Translate): string {
  if (warning.code === 'values') {
    return t('forms.warn.values', { allowed: warning.allowed.map(({ value, name }) => `${value} ${name}`).join(', ') })
  }
  const units = warning.units === undefined ? '' : ` ${warning.units}`

  return t('forms.warn.range', { min: limitText(warning.min), max: limitText(warning.max), units })
}

/**
 * A note of a file, in words.
 *
 * @param note the note
 * @param t looks up a message
 * @returns the words
 */
export function noteText(note: FileNote, t: Translate): string {
  if (note.code === 'duplicate') {
    return t('forms.import.note.duplicate', { id: note.id, lines: note.lines.join(', '), last: note.lines.at(-1) })
  }

  return t(`forms.import.note.${note.code}`, { ...note })
}

/**
 * Why a text is not a parameter file or a snapshot, in words.
 *
 * @param problem the problem
 * @param t looks up a message
 * @returns the words
 */
export function reasonText(problem: SnapshotProblem, t: Translate): string {
  return t(`forms.reason.${problem.code}`, { ...problem })
}

/**
 * That a snapshot is of another vehicle, in words.
 *
 * @param other the vehicles
 * @param t looks up a message
 * @returns the words
 */
export function otherVehicleText(other: OtherVehicle, t: Translate): string {
  return t('forms.problem.otherVehicle', { ...other })
}
