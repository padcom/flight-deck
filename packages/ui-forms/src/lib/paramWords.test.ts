// The words of the parameter list and of what param-metadata says in codes.
import { expect, it } from 'vitest'
import { i18n } from '../testing/testing'
import { listStatusText } from './paramListText'
import { noteText, otherVehicleText, problemText, reasonText, warningText } from './paramWords'
import { changesOf, linesFor, summaryOf } from './stagedChanges'

/**
 * Looks up an English message, as a component's `t` does.
 *
 * @param key the message
 * @param named the values in it
 * @returns the text
 */
const t = (key: string, named: Record<string, unknown> = {}): string => i18n.global.t(key, named)

it('says how complete the list is, and what to do while there is none', () => {
  const counts = { list: 'complete' as const, total: 12, missing: [], shown: 12 }

  expect(listStatusText(counts, t)).toBe('12 parameters')
  expect(listStatusText({ ...counts, total: 1, shown: 1 }, t)).toBe('1 parameter')
  expect(listStatusText({ ...counts, shown: 2 }, t)).toBe('2 of 12 parameters')
  expect(listStatusText({ ...counts, list: 'incomplete', missing: [3, 7] }, t))
    .toBe('Parameters: 12, never arrived: 2 (indexes 3, 7). Download again to retry.')
  expect(listStatusText({ ...counts, list: 'none' }, t)).toBe('Connect to download the parameters.')
  expect(listStatusText({ ...counts, list: 'failed' }, t)).toBe('The download failed.')
})

it('puts the codes of a change, a warning, a note and a file in words', () => {
  expect(problemText({ code: 'range', type: 'INT8', min: -128, max: 127 }, t)).toBe('INT8 goes from -128 to 127')
  expect(problemText({ code: 'otherComponent', file: 154, vehicle: 1 }, t))
    .toBe('for component 154 in the file; the autopilot is component 1')
  expect(warningText({ code: 'range', min: 200, units: 'cm' }, t)).toBe('Outside the usual range 200–… cm')
  expect(warningText({ code: 'values', allowed: [{ value: '0', name: 'Off' }, { value: '1', name: 'On' }] }, t))
    .toBe('Not one of the usual values: 0 Off, 1 On')
  expect(noteText({ code: 'moreMalformed', count: 3 }, t)).toBe('3 more lines are not parameters.')
  expect(noteText({ code: 'moreMalformed', count: 1 }, t)).toBe('1 more line is not a parameter.')
  expect(reasonText({ code: 'snapshotVersion', version: '2', supported: 1 }, t))
    .toBe('snapshot version 2 (this app reads version 1)')
  expect(otherVehicleText({ was: 'A', wasAutopilot: 'B', now: 'C', nowAutopilot: 'D' }, t))
    .toBe('saved from a A (B); this is a C (D)')
})

it('makes the changes to write of the facts: drafts that differ, writes under way, and rejected ones', () => {
  const idle = { draft: null, basis: undefined, write: 'idle' as const }
  const changes = changesOf({
    RTL_ALT: { ...idle, vehicle: 1500, draft: 2000 },
    FENCE_ENABLE: { ...idle, vehicle: 0, draft: 0 },
    ARMING_CHECK: { ...idle, vehicle: 1, draft: 0, write: 'rejected' },
    BATT_CAPACITY: { ...idle, vehicle: 5200, write: 'verified' },
  })

  expect(changes.map(change => [change.id, change.from, change.to, change.write])).toEqual([
    ['ARMING_CHECK', 1, 0, 'rejected'],
    ['RTL_ALT', 1500, 2000, 'idle'],
  ])
  expect(linesFor(changes, {}, t).map(row => row.line?.text ?? null)).toEqual(['✕ the vehicle did not accept the value', null])
  expect(summaryOf(changes, {}, t).urgent).toBe('ARMING_CHECK was not confirmed: the vehicle did not accept the value.')
  expect(summaryOf([], {}, t)).toEqual({ polite: '', urgent: '' })
})
