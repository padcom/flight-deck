// The UI's settings in a storage: read once, the default for what is missing or not of its shape, written back on a change.
import { nextTick } from 'vue'
import { expect, it } from 'vitest'
import { type SettingsStorage, namesSetting, oneOfSetting, persisted } from './settings'

/**
 * A storage in memory.
 *
 * @param kept what it holds at first
 * @returns the storage and what it holds
 */
function memory(kept: Record<string, string> = {}): SettingsStorage & { kept: Record<string, string> } {
  return {
    kept,
    getItem: key => kept[key] ?? null,
    setItem: (key, value) => {
      kept[key] = value
    },
    removeItem: () => undefined,
  }
}

it('reads a setting kept before, and writes it back when it changes', async () => {
  const storage = memory({ 'flight-deck:names': '["RTL_ALT"]' })
  const names = persisted(storage, 'flight-deck:names', [], namesSetting)
  expect(names.value).toEqual(['RTL_ALT'])
  names.value = [...names.value, 'FENCE_RADIUS']
  await nextTick()
  expect(storage.kept['flight-deck:names']).toBe('["RTL_ALT","FENCE_RADIUS"]')
})

it('gives the default for a setting that is missing, not JSON, or not of its shape', () => {
  const storage = memory({ a: 'not json', b: '[1, 2]', c: '"sideways"' })
  expect(persisted(storage, 'missing', ['X'], namesSetting).value).toEqual(['X'])
  expect(persisted(storage, 'a', [], namesSetting).value).toEqual([])
  expect(persisted(storage, 'b', [], namesSetting).value).toEqual([])
  expect(persisted(storage, 'c', 'full', oneOfSetting(['standard', 'full'])).value).toBe('full')
})

it('reads one of some texts', () => {
  const view = oneOfSetting(['standard', 'full'] as const)
  expect(view('standard')).toBe('standard')
  expect(view(3)).toBeUndefined()
})
