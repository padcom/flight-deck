// The commands of the simulation, and of the Tuning view.
import { expect, it } from 'vitest'
import { targetOf } from './link'
import { testContext, testRegistry } from './testing'

it('starts the simulation only with a program', () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  expect(registry.availability('sitl.start')).toMatchObject({ reasonKey: 'sitl.reason.program' })
  expect(registry.availability('sitl.stop')).toMatchObject({ reasonKey: 'sitl.reason.not' })
  ctx.tools.link.sitlForm.value = { ...ctx.tools.link.sitlForm.value, program: '/a' }
  expect(registry.availability('sitl.start')).toEqual({ enabled: true })
})

it('draws a value over time, or no more', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  await registry.invoke('tuning.toggle', { field: 'yaw' })
  await registry.invoke('tuning.toggle', { field: 'roll' })
  expect(ctx.quick.tuning.value).toEqual(['pitch', 'yaw'])
})

it('connects to WebSockets', () => {
  expect(targetOf({ kind: 'ws', host: 'ws://a:1' })).toEqual({ kind: 'ws', url: 'ws://a:1' })
  expect(targetOf({ kind: 'ws', host: 'a' })).toBeNull()
})
