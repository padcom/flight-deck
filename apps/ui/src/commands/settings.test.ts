// The commands of the settings and of the keyboard shortcuts.
import { expect, it } from 'vitest'
import { testContext, testRegistry } from './testing'

it('changes a setting, and refuses a value it can\'t have', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  await registry.invoke('settings.set', { name: 'length', value: 'ft' })
  await registry.invoke('settings.set', { name: 'allHz', value: '4' })
  await registry.invoke('settings.set', { name: 'loadParams', value: 'true' })
  expect(ctx.preferences.units.value.length).toBe('ft')
  expect(ctx.preferences.rates.value).toMatchObject({ all: 4, attitude: 50 })
  expect(ctx.preferences.settings.loadParams.value).toBe(true)

  for (const [name, value] of [['length', 'inch'], ['allHz', '0'], ['loadParams', 'maybe'], ['toString', 'x']] as const) {
    expect(registry.availability('settings.set', { name, value })).toMatchObject({ enabled: false })
  }
})

it('gives a command keys, a dangerous one only with a modifier', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  const slot = (id: string) => ({ id, args: '{}', scope: 'global' })
  await registry.invoke('keys.set', { ...slot('nav.flight'), chord: 'F9' })
  expect(ctx.shortcuts.changes.value).toEqual([{ id: 'nav.flight', args: {}, scope: 'global', chord: 'F9' }])
  expect(await registry.invoke('keys.set', { ...slot('mission.write'), chord: 'W' }))
    .toMatchObject({ reasonKey: 'keys.dangerousNeedsModifier' })
  expect(await registry.invoke('keys.set', { ...slot('nothing'), chord: 'F8' })).toMatchObject({ reasonKey: 'keys.unknown' })
  await registry.invoke('keys.reset', slot('nav.flight'))
  expect(ctx.shortcuts.changes.value).toEqual([])
  expect(await registry.invoke('keys.resetAll')).toMatchObject({ status: 'disabled' })
})

it('saves the shortcuts to a file and loads them, and nothing from another file', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  ctx.shortcuts.set({ id: 'nav.flight', args: {}, scope: 'global' }, 'F9')
  await registry.invoke('keys.export')
  ctx.shortcuts.reset()
  ctx.chosenFile.value = ctx.saved[0]!.text
  await registry.invoke('keys.import')
  expect(ctx.shortcuts.changes.value).toHaveLength(1)
  ctx.chosenFile.value = '{"a": 1}'
  await registry.invoke('keys.import')
  expect(ctx.shortcuts.changes.value).toHaveLength(1)
  expect(ctx.pushed.map(toast => toast.id)).toEqual(['keys.import'])
})
