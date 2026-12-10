// The parameters' commands.
import { expect, it } from 'vitest'
import { connectTo, heard, testContext, testRegistry } from './testing'

it('downloads the parameters once a vehicle is heard from, not while they are coming', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  await expect(registry.invoke('params.download')).resolves.toEqual({ status: 'disabled', reasonKey: 'vehicle.notConnected' })
  connectTo(ctx, heard(false))
  await expect(registry.invoke('params.download')).resolves.toMatchObject({ status: 'done', value: { kind: 'ready' } })
  ctx.params.state.value = { kind: 'downloading', received: 1, total: 2, method: null }
  await expect(registry.invoke('params.download')).resolves.toEqual({ status: 'disabled', reasonKey: 'setup.reason.downloading' })
  expect(ctx.calls).toEqual([{ name: 'download' }])
})

it('writes the drafts, and says there are none to write', async () => {
  const ctx = testContext()
  connectTo(ctx, heard(false))
  const { registry } = testRegistry(ctx)
  await expect(registry.invoke('params.write')).resolves.toEqual({ status: 'disabled', reasonKey: 'setup.reason.noDrafts' })
  ctx.drafts.push('FENCE_RADIUS')
  await expect(registry.invoke('params.write')).resolves.toMatchObject({ status: 'done' })
  expect(ctx.calls).toEqual([{ name: 'writeAll' }])
})

it('asks for the parameters again once others were switched on, and says when a reboot is needed', async () => {
  const ctx = testContext()
  connectTo(ctx, heard(false))
  const { registry } = testRegistry(ctx)
  ctx.drafts.push('BATT_MONITOR')
  let value = 0
  Object.assign(ctx.params, {
    facts: () => ({ vehicle: value, draft: 4, basis: 0, write: 'verified' }), meta: () => ({ rebootRequired: true }),
    writeAll: () => {
      value = 4

      return Promise.resolve()
    },
  })
  await registry.invoke('params.write')
  expect(ctx.calls).toEqual([{ name: 'download' }])
  expect(ctx.pushed).toMatchObject([{ severity: 'warning' }])
})

it('does not ask for the parameters again when a thing of the onboard OSD is shown', async () => {
  const ctx = testContext()
  connectTo(ctx, heard(false))
  const { registry } = testRegistry(ctx)
  ctx.drafts.push('OSD1_ALTITUDE_EN')
  let value = 0
  Object.assign(ctx.params, {
    facts: () => ({ vehicle: value, draft: 1, basis: 0, write: 'verified' }), meta: () => ({ rebootRequired: false }),
    writeAll: () => {
      value = 1

      return Promise.resolve()
    },
  })
  await registry.invoke('params.write')
  expect(ctx.calls).toEqual([])
})

it('sets the pressure on the ground', async () => {
  const ctx = testContext()
  connectTo(ctx, heard(false))
  const { registry } = testRegistry(ctx)
  const written: number[] = []
  Object.assign(ctx.params, {
    has: () => true, facts: () => ({ vehicle: 100_000, draft: null, basis: undefined, write: 'idle' }),
    draft: (_: string, value: number) => written.push(value),
  })
  await registry.invoke('vehicle.qnh', { pressure: 1020 })
  await registry.invoke('vehicle.baroHeight', { metres: 10 })
  expect(written).toEqual([102_000, 100_111])
})

it("takes a ready-made frame's parameters to review", async () => {
  const ctx = testContext()
  connectTo(ctx, heard(false))
  ctx.params.values.value = new Map([['X', { name: 'X', value: 0, type: 9 }]])
  const { registry } = testRegistry(ctx)
  await registry.invoke('params.frame', { file: 'None.param' })
  expect(ctx.pushed).toMatchObject([{ severity: 'error' }])
  await registry.invoke('params.frame', { file: 'Frame.param' })
  expect(ctx.paramList.review.value).toEqual({ kind: 'load', text: 'X,1' })
})

it('moves a compass in their order', async () => {
  const ctx = testContext()
  connectTo(ctx, heard(false))
  const ids: Record<string, number> = { COMPASS_PRIO1_ID: 1, COMPASS_PRIO2_ID: 2 }
  Object.assign(ctx.params, {
    facts: (name: string) => ({ vehicle: ids[name], draft: null }), draft: (name: string, value: number) => {
      ids[name] = value
    },
  })
  await testRegistry(ctx).registry.invoke('compass.place', { id: 2, to: 0 })
  expect(ids).toEqual({ COMPASS_PRIO1_ID: 2, COMPASS_PRIO2_ID: 1, COMPASS_PRIO3_ID: 0 })
})
