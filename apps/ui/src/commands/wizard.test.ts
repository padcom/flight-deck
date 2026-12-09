// The wizard's commands.
import { expect, it } from 'vitest'
import { stepsOf } from '../wizard/steps'
import { connectTo, heard, testContext, testRegistry } from './testing'

it('goes through the steps, and starts over', async () => {
  const ctx = testContext()
  const { registry, asked } = testRegistry(ctx)
  const STEPS = stepsOf('copter')
  const [first, second] = STEPS
  await registry.invoke('wizard.next', { step: 'parts' })
  expect([ctx.screen.value, ctx.page.value, ctx.wizard.done.value]).toEqual(['wizard', first!.id, []])
  await registry.invoke('wizard.next', { step: first!.id })
  await registry.invoke('wizard.step', { step: first!.id })
  await registry.invoke('wizard.next', { step: first!.id })
  expect([ctx.page.value, ctx.wizard.done.value]).toEqual([second!.id, [first!.id]])
  await registry.invoke('wizard.next', { step: STEPS.at(-1)!.id })
  expect(ctx.page.value).toBe('parts')
  await registry.invoke('wizard.reset')
  expect([asked.length, ctx.wizard.done.value]).toEqual([1, []])
  await expect(registry.invoke('wizard.reset')).resolves.toMatchObject({ status: 'disabled' })
})

it('goes through the steps of the kind of vehicle chosen, or connected', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  ctx.wizard.parts.value = { ...ctx.wizard.parts.value, vehicle: 'rover' }
  await registry.invoke('wizard.next', { step: 'parts' })
  expect(ctx.page.value).toBe(stepsOf('rover')[0]!.id)
  await registry.invoke('wizard.next', { step: stepsOf('heli')[0]!.id })
  expect(ctx.page.value).toBe(stepsOf('heli')[1]!.id)
  connectTo(ctx, heard(false))
  await registry.invoke('wizard.next', { step: 'parts' })
  expect(ctx.page.value).toBe(stepsOf('copter')[0]!.id)
})

it('makes drafts of the values chosen that the vehicle has, and writes nothing', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  const args = { step: '10_battery', names: 'BATT_LOW_VOLT,BATT_CRT_VOLT' }
  await expect(registry.invoke('wizard.use', args)).resolves.toMatchObject({ status: 'disabled' })
  connectTo(ctx, heard(false))
  ctx.wizard.parts.value = { ...ctx.wizard.parts.value, cells: 4 }
  ctx.params.values.value = new Map(
    ['BATT_LOW_VOLT', 'BATT_FS_LOW_ACT'].map(name => [name, { name, value: 0, type: 9, index: 0 }]),
  )
  await registry.invoke('wizard.use', args)
  expect(ctx.calls.filter(({ name }) => ['draft', 'writeAll'].includes(name))).toHaveLength(1)
  await registry.invoke('wizard.use', { step: 'none', names: 'X' })
  expect(ctx.calls.filter(({ name }) => name === 'draft')).toHaveLength(1)
})
