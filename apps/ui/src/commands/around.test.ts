// The commands of the passthrough and of the moving base.
import { expect, it } from 'vitest'
import { connectTo, heard, testContext, testRegistry } from './testing'

it('passes the GPS on only while the vehicle is disarmed', async () => {
  const ctx = testContext()
  const { registry, asked } = testRegistry(ctx)
  expect(registry.availability('passthrough.start')).toMatchObject({ enabled: false })
  connectTo(ctx, heard(true))
  expect(registry.availability('passthrough.start')).toMatchObject({ reasonKey: 'flight.reason.armed' })
  connectTo(ctx, heard(false))
  await registry.invoke('passthrough.start')
  expect(asked).toHaveLength(1)
  expect(ctx.calls.at(-1)!.param).toMatchObject({ device: 2, port: 5001 })
  ctx.tools.around.passthrough.value = { on: true, toVehicle: 0, fromVehicle: 0 }
  await registry.invoke('passthrough.stop')
  expect(registry.availability('passthrough.start')).toMatchObject({ reasonKey: 'passthrough.reason.running' })
})

it('asks before the rally points are replaced by the base', async () => {
  const ctx = testContext()
  const { registry, asked } = testRegistry(ctx)
  const { baseForm } = ctx.tools.around
  expect(registry.availability('base.start')).toMatchObject({ reasonKey: 'ports.reason.none' })
  baseForm.value = { ...baseForm.value, path: '/dev/gps' }
  await registry.invoke('base.start')
  expect(asked).toEqual([])
  baseForm.value = { ...baseForm.value, rally: true }
  await registry.invoke('base.start')
  expect(asked).toHaveLength(1)
  expect(ctx.calls.map(({ param }) => param)).toMatchObject([{ rally: false }, { rally: true, path: '/dev/gps' }])
})
