// The parameter files' commands: save in each format, load and compare with a file chosen (opened for review on the Full
// Parameter List), compare with the defaults once they are known.
import { expect, it } from 'vitest'
import { FULL_LIST_PAGE } from '../config/paramList'
import { fileOf } from './paramFiles'
import { connectTo, heard, testContext, testRegistry } from './testing'

/**
 * A context connected to a copter with two parameters.
 *
 * @returns the context
 */
function withParams() {
  const ctx = testContext()
  connectTo(ctx, heard(false))
  ctx.params.values.value = new Map([
    ['FENCE_RADIUS', { name: 'FENCE_RADIUS', value: 150, type: 9 }],
    ['FENCE_ENABLE', { name: 'FENCE_ENABLE', value: 1, type: 2 }],
  ])

  return ctx
}

it('saves the parameters as a parameter file, named with the date, and refuses before they are downloaded', async () => {
  const empty = testContext()
  await expect(testRegistry(empty).registry.invoke('params.save')).resolves
    .toEqual({ status: 'disabled', reasonKey: 'params.reason.noParams' })
  const ctx = withParams()
  const { registry } = testRegistry(ctx)
  await expect(registry.invoke('params.save')).resolves.toMatchObject({ status: 'done' })
  expect(ctx.saved[0]?.name).toMatch(/^parameters-\d{4}-\d{2}-\d{2}\.param$/u)
  expect(ctx.saved[0]?.text).toContain('FENCE_ENABLE,1\nFENCE_RADIUS,150')
})

it('saves in each format: MAVProxy, QGroundControl with the vehicle\'s ids and types, and a snapshot', () => {
  const ctx = withParams()
  const now = new Date('2026-12-06T10:00:00Z')
  expect(fileOf(ctx, 'parm', now).name).toBe('parameters-2026-12-06.parm')
  expect(fileOf(ctx, 'qgc', now).text).toContain('1\t1\tFENCE_RADIUS\t150\t9')
  const snapshot = fileOf(ctx, 'snapshot', now)
  expect(snapshot.name).toBe('parameters-2026-12-06.json')
  expect(JSON.parse(snapshot.text)).toMatchObject({ vehicle: { type: 'QUADROTOR', autopilot: 'ARDUPILOTMEGA' } })
})

it('loads a file chosen for review on the Full Parameter List, and does nothing when none is chosen', async () => {
  const ctx = withParams()
  const { registry } = testRegistry(ctx)
  await expect(registry.invoke('params.load')).resolves.toEqual({ status: 'done', value: null })
  expect(ctx.paramList.review.value).toBeNull()
  ctx.chosenFile.value = 'FENCE_RADIUS,200\n'
  await registry.invoke('params.load')
  expect(ctx.paramList.review.value).toEqual({ kind: 'load', text: 'FENCE_RADIUS,200\n' })
  expect([ctx.screen.value, ctx.page.value]).toEqual(['config', FULL_LIST_PAGE])
})

it('compares with a file chosen, and with the defaults only once the vehicle gave them', async () => {
  const ctx = withParams()
  const { registry } = testRegistry(ctx)
  ctx.chosenFile.value = 'FENCE_RADIUS,200\n'
  await registry.invoke('params.compare')
  expect(ctx.paramList.review.value).toEqual({ kind: 'compare', other: { kind: 'file', text: 'FENCE_RADIUS,200\n' } })
  await expect(registry.invoke('params.compareDefaults')).resolves
    .toEqual({ status: 'disabled', reasonKey: 'params.reason.noDefaults' })
  ctx.params.defaults.value = new Map([['FENCE_RADIUS', 300]])
  await registry.invoke('params.compareDefaults')
  const defaults = ctx.params.defaults.value
  expect(ctx.paramList.review.value).toEqual({ kind: 'compare', other: { kind: 'defaults', defaults } })
})

it('opens a file without a vehicle, to be changed', async () => {
  const ctx = testContext()
  ctx.vehicle.link.value = { kind: 'disconnected' }
  const { registry } = testRegistry(ctx)
  ctx.chosenFile.value = 'FENCE_RADIUS,200\n'
  await registry.invoke('params.load')
  expect(ctx.calls.at(-1)).toEqual({ name: 'openFile', param: [{ name: 'FENCE_RADIUS', value: 200, type: 9 }] })
  expect(ctx.page.value).toBe(FULL_LIST_PAGE)
  ctx.calls.length = 0
  ctx.chosenFile.value = 'nothing of the kind'
  await registry.invoke('params.load')
  expect(ctx.calls).toEqual([])
})
