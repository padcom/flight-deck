// The rows of the list of shortcuts.
import { ENABLED } from '@flight-deck/commands'
import { expect, it } from 'vitest'
import { shortcutRows } from './shortcutRows'

const base = { groupKey: 'g', isEnabled: () => ENABLED, run: () => undefined }
const commands = [
  { ...base, id: 'z', labelKey: 'Zoom' },
  { ...base, id: 'hidden', labelKey: 'Hidden', listed: false },
  { ...base, id: 'mode', labelKey: 'Mode', entries: () => [{ id: 'mode', args: { n: 1 }, label: 'Mode: Auto' }] },
]
const parts = {
  commands, context: null, say: (key: string) => key,
  bindings: [
    { id: 'mode', args: { n: 1 }, scope: 'global', chord: 'F2' },
    { id: 'hidden', args: {}, scope: 'plan', chord: 'F3' },
  ],
}

it('has a row for each shortcut, and for each command without one', () => {
  expect(shortcutRows(parts, '').map(row => `${row.label} ${row.chord}`)).toEqual(['Hidden F3', 'Mode: Auto F2', 'Zoom '])
})

it('finds rows by words and by keys', () => {
  expect(shortcutRows(parts, 'zoo').map(row => row.id)).toEqual(['z'])
  expect(shortcutRows(parts, 'f2').map(row => row.id)).toEqual(['mode'])
})
