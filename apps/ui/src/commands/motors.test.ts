// The motor test's commands.
import { expect, it, vi } from 'vitest'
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

it('spins one motor after the other, until it is stopped', async () => {
  vi.useFakeTimers()
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  connectTo(ctx, heard(false))
  const all = { count: 4, throttle: 5, seconds: 1 }
  expect(await registry.invoke('motor.sequence', all)).toMatchObject({ status: 'disabled' })
  ctx.propsOff.value = true
  const running = registry.invoke('motor.sequence', all)
  await vi.advanceTimersByTimeAsync(2300)
  expect(ctx.calls.map(({ param }) => param)).toEqual([SPIN, { ...SPIN, motor: 2 }])
  await registry.invoke('motor.stop')
  await vi.advanceTimersByTimeAsync(10_000)
  await running
  expect(ctx.calls.map(({ name }) => name)).toEqual(['testMotor', 'testMotor', 'stopMotor'])
  vi.useRealTimers()
})
