// The values under the HUD.
import { expect, it } from 'vitest'
import { HUD_CHOICES } from './hud'
import { testContext, testRegistry } from './testing'

it('adds values under the HUD and takes them away', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  await registry.invoke('hud.add', { field: 'climb' })
  await registry.invoke('hud.add', { field: 'nonsense' })
  await registry.invoke('hud.remove', { field: 'airspeed' })
  expect(ctx.quick.hud.value).toEqual(['climb'])
  expect((await HUD_CHOICES['hud.remove']!(ctx)).field!.map(({ value }) => value)).toEqual(['climb'])
  expect((await HUD_CHOICES['hud.add']!(ctx)).field!.map(({ value }) => value)).not.toContain('climb')
})
