// The motor test's commands.
import { expect, it } from 'vitest'
import { connectTo, heard, testContext, testRegistry } from './testing'

const SPIN = { motor: 1, throttle: 5, seconds: 1 }

it('asks whether the propellers are off, unless the page was told so', async () => {
  const ctx = testContext()
  const { registry, asked } = testRegistry(ctx, false)
  connectTo(ctx, heard(false))
  await registry.invoke('motor.test', SPIN)
  expect([asked.length, ctx.calls.length]).toEqual([1, 0])
  ctx.propsOff.value = true
  await registry.invoke('motor.test', SPIN)
  expect([asked.length, ctx.calls]).toEqual([1, [{ name: 'testMotor', param: SPIN }]])
})

it('spins nothing while armed, nor past its limits', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  ctx.propsOff.value = true
  connectTo(ctx, heard(true))
  expect(await registry.invoke('motor.test', SPIN)).toMatchObject({ status: 'disabled' })
  connectTo(ctx, heard(false))
  await registry.invoke('motor.test', { ...SPIN, throttle: 30 })
  await registry.invoke('motor.test', { ...SPIN, seconds: 5 })
  expect(ctx.calls).toEqual([])
})

it('stops', async () => {
  const ctx = testContext()
  connectTo(ctx, heard(true))
  await testRegistry(ctx).registry.invoke('motor.stop')
  expect(ctx.calls).toEqual([{ name: 'stopMotor' }])
})
