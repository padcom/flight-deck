// What the list of changes to write says, from plain values (no DOM), from Drone Configurator's lib/params/stagedChanges.ts
// (MIT). Drone Configurator kept a queue of changes; here the changes are the parameters' facts (param-metadata's FieldFacts): a
// parameter is in the list while it has a draft that is not the vehicle's value, or while its write is under way or was
// rejected. A write the vehicle read back leaves the list (its draft is gone).
import { type FieldFacts, compareNames } from '@flight-deck/param-metadata'
import type { Translate } from './paramWords'

/** One change: a parameter, the vehicle's value, the value to write, and how its write stands. */
export interface StagedChange {
  /** The parameter's name. */
  id: string
  /** The vehicle's value (undefined: not known). */
  from: number | undefined
  /** The value to write. */
  to: number
  /** Where its write is. */
  write: FieldFacts['write']
}

/** One line about a change whose write is under way or was rejected. */
export interface StagedLine {
  /** How it looks. */
  tone: 'ok' | 'error' | ''
  /** What it says. */
  text: string
}

/** One row of the list. */
export interface StagedRow {
  /** The change. */
  change: StagedChange
  /** The words for its write, if there is one to speak of. */
  line: StagedLine | null
  /** Whether it can still be taken out (nothing is being written). */
  discardable: boolean
}

/**
 * Whether a parameter's facts are a change to list.
 *
 * @param facts the facts
 * @returns true for a draft that differs from the vehicle's value, or a write under way or rejected
 */
function isStaged(facts: FieldFacts): boolean {
  const drafted = facts.draft !== null
  const differs = drafted && !Object.is(facts.draft, facts.vehicle)

  return [differs, facts.write === 'writing', drafted && facts.write === 'rejected'].some(Boolean)
}

/**
 * The changes of the parameters, by name.
 *
 * @param facts the facts of each parameter, by name
 * @returns the changes, in the natural order of the names
 */
export function changesOf(facts: Readonly<Record<string, FieldFacts>>): StagedChange[] {
  return Object.entries(facts)
    .filter(([, one]) => isStaged(one))
    .map(([id, one]) => ({ id, from: one.vehicle, to: one.draft ?? one.vehicle ?? 0, write: one.write }))
    .sort((a, b) => compareNames(a.id, b.id))
}

/**
 * The line for a change.
 *
 * @param change the change
 * @param rejection why the vehicle rejected it, if it said
 * @param translate looks up a message
 * @returns the line, or null when there is nothing to say
 */
function lineOf(change: StagedChange, rejection: string | undefined, translate: Translate): StagedLine | null {
  if (change.write === 'writing') {
    return { tone: '', text: translate('forms.staged.writingOne') }
  }
  const detail = rejection ?? translate('forms.staged.noReason')

  return change.write === 'rejected' ? { tone: 'error', text: translate('forms.staged.notVerified', { detail }) } : null
}

/**
 * The rows of the list.
 *
 * @param changes the changes
 * @param rejections why the vehicle rejected a write, by name
 * @param translate looks up a message
 * @returns a row for each change
 */
export function linesFor(
  changes: readonly StagedChange[],
  rejections: Readonly<Record<string, string>>,
  translate: Translate,
): StagedRow[] {
  const writing = changes.some(change => change.write === 'writing')

  return changes.map(change => ({ change, line: lineOf(change, rejections[change.id], translate), discardable: !writing }))
}

/** What the list says under it: politely while writing, at once when a write was rejected. */
export interface StagedSummary {
  /** The polite line (empty: nothing to say). */
  polite: string
  /** The urgent line (empty: nothing to say). */
  urgent: string
}

/**
 * What the list says about the writing.
 *
 * @param changes the changes
 * @param rejections why the vehicle rejected a write, by name
 * @param translate looks up a message
 * @returns the lines
 */
export function summaryOf(
  changes: readonly StagedChange[],
  rejections: Readonly<Record<string, string>>,
  translate: Translate,
): StagedSummary {
  if (changes.some(change => change.write === 'writing')) {
    return { polite: translate('forms.staged.writing'), urgent: '' }
  }
  const failed = changes.find(change => change.write === 'rejected')
  if (!failed) {
    return { polite: '', urgent: '' }
  }
  // The sentence ends with its own full stop: a detail that ends with one (a message of the vehicle) would double it.
  const detail = (rejections[failed.id] ?? translate('forms.staged.noReason')).replace(/[.\s]+$/u, '')

  return { polite: '', urgent: translate('forms.staged.alertFailed', { id: failed.id, detail }) }
}
