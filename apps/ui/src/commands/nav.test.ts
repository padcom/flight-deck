// The screens' commands.
import { expect, it } from 'vitest'
import { testContext, testRegistry } from './testing'

it('goes to Setup and back to Flight Data, the current screen\'s command being the active one', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  const active = (id: string) => registry.get(id)?.isActive?.(ctx)
  expect(active('nav.flight')).toBe(true)
  await registry.invoke('nav.config')
  expect(ctx.screen.value).toBe('config')
  expect(active('nav.config')).toBe(true)
  await registry.invoke('nav.flight')
  expect(ctx.screen.value).toBe('flight')
})
