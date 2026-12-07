// What the settings do by themselves.
import { flushPromises } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { connectTo, heard, testContext } from './commands/testing'
import { followPreferences } from './followPreferences'

it('tells the backend the rates, and again when they change', async () => {
  const ctx = testContext()
  const told: unknown[] = []
  const stop = followPreferences(ctx, rates => told.push(rates))
  ctx.preferences.settings.allHz.value = 4
  await flushPromises()
  stop()
  expect(told).toMatchObject([{ all: 10, attitude: 50 }, { all: 4, attitude: 50, position: 0 }])
})

it('reads only what the vehicle holds on connecting unless the settings say more', async () => {
  const ctx = testContext()
  followPreferences(ctx, () => undefined)
  connectTo(ctx, heard(false))
  await flushPromises()
  expect(ctx.calls.map(call => call.name)).toEqual(['missionRead', 'missionRead', 'missionRead'])
  expect(ctx.plan.plan.value.items).toEqual([])
})

it('reads the parameters and the mission on connecting, the mission into an empty planner only', async () => {
  const ctx = testContext()
  ctx.preferences.settings.loadParams.value = true
  ctx.preferences.settings.loadMission.value = true
  followPreferences(ctx, () => undefined)
  connectTo(ctx, heard(false))
  await flushPromises()
  expect(ctx.calls.map(call => call.name)).toEqual(['download', 'missionRead', 'missionRead', 'missionRead'])
  expect(ctx.plan.plan.value.items).toHaveLength(1)
  ctx.vehicle.link.value = { kind: 'disconnected' }
  await flushPromises()
  connectTo(ctx, heard(false))
  await flushPromises()
  expect(ctx.plan.plan.value.items).toHaveLength(1)
})

it('reads the mission again when another ground station wrote it', async () => {
  vi.useFakeTimers()
  const ctx = testContext()
  const stop = followPreferences(ctx, () => undefined)
  connectTo(ctx, heard(false))
  await vi.advanceTimersByTimeAsync(100)
  ctx.mission.held.value = { ...ctx.mission.held.value, mission: [] }
  ctx.calls.length = 0

  const says = async (missionTotal: number): Promise<void> => {
    const state = ctx.vehicle.state.value
    ctx.vehicle.state.value = { ...state, values: { ...state.values, missionTotal } }
    await vi.advanceTimersByTimeAsync(3500)
  }
  await says(0)
  expect(ctx.calls).toEqual([])
  await says(4)
  expect(ctx.calls.map(call => call.name)).toEqual(['missionRead'])
  stop()
  vi.useRealTimers()
})
