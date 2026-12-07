// What the errors and events of a log mean, in words. Pure.
import type { OpenLog } from '@flight-deck/contract'

/** An error or an event of a log. */
export type Note = OpenLog['notes'][number]

/** What says a message, and whether there is one. */
export interface Words {
  /** The message of a key. */
  t(key: string, values?: Record<string, unknown>): string
  /** Whether there is one. */
  te(key: string): boolean
}

/** Something of a time that the graphs can show. */
export interface Mark {
  /** What kind of thing. */
  kind: 'modes' | 'errors' | 'events' | 'messages'
  /** When (s). */
  time: number
  /** What. */
  text: string
}

/** The kinds of marks. */
export const KINDS: readonly Mark['kind'][] = ['modes', 'errors', 'events', 'messages']

/** The subsystems whose codes are not errors by number: a fence's are what was breached, and so on. */
const FENCE = 9

/** How the codes of a subsystem are said. */
const CODES: Readonly<Record<number, string>> = { 10: 'logs.errorMode', 24: 'logs.errorCore' }

/** What codes mean in every subsystem. */
const GENERAL: Readonly<Record<number, string>> = { 0: 'logs.errorResolved', 1: 'logs.errorFailed', 4: 'logs.errorUnhealthy' }

/**
 * The message of the first key there is.
 *
 * @param words says messages
 * @param keys the keys
 * @param code the code in it
 * @returns the message
 */
function firstOf(words: Words, keys: readonly (string | undefined)[], code: number): string {
  const key = keys.find(one => one !== undefined && words.te(one))

  return words.t(key!, { code })
}

/**
 * The fences that were breached.
 *
 * @param words says messages
 * @param code their bits
 * @returns their names
 */
function breached(words: Words, code: number): string {
  const fences = [1, 2, 4, 8].filter(bit => (code & bit) !== 0).map(bit => words.t(`logs.fenceBit.${bit}`))

  return words.t('logs.errorFence', { fences: fences.join(', ') })
}

/**
 * What went wrong in a subsystem.
 *
 * @param words says messages
 * @param subsystem the subsystem
 * @param code the code
 * @returns the text
 */
function wrong(words: Words, subsystem: number, code: number): string {
  if (subsystem === FENCE && code !== 0) {
    return breached(words, code)
  }

  return firstOf(words, [CODES[subsystem], `logs.errorCode.${subsystem}-${code}`, GENERAL[code], 'logs.errorNumber'], code)
}

/**
 * An error or an event, in words.
 *
 * @param words says messages
 * @param note the error or event
 * @returns the text
 */
export function noteText(words: Words, note: Note): string {
  const { subsystem, code } = note
  if (subsystem === null) {
    return firstOf(words, [`logs.event.${code}`, 'logs.otherEvent'], code)
  }
  const named = firstOf(words, [`logs.subsystem.${subsystem}`, 'logs.otherSubsystem'], subsystem)

  return words.t('logs.errorText', { subsystem: named, what: wrong(words, subsystem, code) })
}

/**
 * All that a log's graphs can show beside their lines.
 *
 * @param words says messages
 * @param log the log
 * @returns the marks, in order
 */
export function marksOf(words: Words, log: Pick<OpenLog, 'modes' | 'notes' | 'texts'>): Mark[] {
  return [
    ...log.modes.map(one => ({ ...one, kind: 'modes' as const })),
    ...log.notes.map(one => ({
      time: one.time, kind: one.subsystem === null ? 'events' as const : 'errors' as const, text: noteText(words, one),
    })),
    ...log.texts.map(one => ({ ...one, kind: 'messages' as const })),
  ].sort((a, b) => a.time - b.time)
}
