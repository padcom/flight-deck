// The keyboard shortcuts: the user's changes over the defaults.
import { type Command, ENABLED } from '@flight-deck/commands'
import { nextTick } from 'vue'
import { expect, it } from 'vitest'
import { createShortcuts, readChanges } from './shortcuts'

const command = (id: string, more: Partial<Command<unknown>> = {}): Command<unknown> => ({
  id, labelKey: id, groupKey: 'g', isEnabled: () => ENABLED, run: () => undefined, ...more,
})
const COMMANDS = [command('a', { keys: [{ chord: 'Mod+A' }] }), command('b'), command('danger', { dangerous: true })]
const slot = (id: string) => ({ id, args: {}, scope: 'global' })

/**
 * Shortcuts over a storage in memory.
 *
 * @param kept what it holds
 * @returns the shortcuts
 */
function shortcuts(kept: Record<string, string> = {}) {
  const made = createShortcuts({
    getItem: key => kept[key] ?? null, setItem: (key, value) => { kept[key] = value }, removeItem: () => undefined,
  }, false)
  made.use(COMMANDS)

  return made
}

const chords = (made: ReturnType<typeof shortcuts>) => made.bindings.value.map(b => `${b.id} ${b.chord}`)

it('adds, changes and removes keys, and keeps the changes for the next window', async () => {
  const kept: Record<string, string> = {}
  const made = shortcuts(kept)
  expect(chords(made)).toEqual(['a Mod+A'])
  made.set(slot('b'), 'F5')
  made.set(slot('a'), 'F6')
  expect(chords(made)).toEqual(['a F6', 'b F5'])
  made.set(slot('a'), null)
  await nextTick()
  expect(chords(shortcuts(kept))).toEqual(['b F5'])
  made.reset(slot('a'))
  expect(chords(made)).toEqual(['a Mod+A', 'b F5'])
  made.reset()
  expect(chords(made)).toEqual(['a Mod+A'])
})

it('finds who has some keys, however they are written', () => {
  expect(shortcuts().holder('Ctrl+A', 'global')?.id).toBe('a')
  expect(shortcuts().holder('Ctrl+A', 'plan')).toBeUndefined()
})

it('never gives a dangerous command a key without a modifier, not from a file either', () => {
  const made = shortcuts()
  made.changes.value = [{ ...slot('danger'), chord: 'X' }]
  expect(chords(made)).toEqual(['a Mod+A'])
  made.changes.value = [{ ...slot('danger'), chord: 'Ctrl+X' }]
  expect(chords(made)).toEqual(['a Mod+A', 'danger Ctrl+X'])
})

it('reads changes, and nothing else', () => {
  expect(readChanges([{ ...slot('a'), chord: null }])).toHaveLength(1)

  const keys = [{ ...slot('a'), chord: 'Foo+Bar' }]
  for (const bad of [null, {}, [1], [{ id: 'a' }], keys, [{ ...slot('a'), args: [1], chord: 'A' }]]) {
    expect(readChanges(bad)).toBeUndefined()
  }
})
