// The commands of the user's own checks.
import { expect, it } from 'vitest'
import { testContext, testRegistry } from './testing'

it('adds, ticks, unticks and removes a check', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  const { names, ticked } = ctx.preflight
  await registry.invoke('preflight.add', { name: ' Props ' })
  await registry.invoke('preflight.add', { name: 'Props' })
  expect(names.value).toEqual(['Props'])
  await registry.invoke('preflight.tick', { name: 'Props', on: true })
  expect(ticked.value).toEqual(['Props'])
  await registry.invoke('preflight.untick')
  expect(ticked.value).toEqual([])
  await registry.invoke('preflight.remove', { name: 'Props' })
  expect(names.value).toEqual([])
  await expect(registry.invoke('preflight.tick', { name: 'Props', on: true })).resolves.toMatchObject({ status: 'disabled' })
})
