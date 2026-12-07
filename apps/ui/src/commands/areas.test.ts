// The commands of the fences, the rally points and the polygon.
import { expect, it } from 'vitest'
import { connectTo, heard, testContext, testRegistry } from './testing'

/**
 * The commands over a connected vehicle.
 *
 * @param armed whether it is armed
 * @returns the context and the registry
 */
function connected(armed = false) {
  const ctx = testContext()
  connectTo(ctx, heard(armed))

  return { ctx, ...testRegistry(ctx) }
}

it('draws a fence, and writes it once it has three corners', async () => {
  const { ctx, registry, asked } = connected()
  await registry.invoke('fence.polygon', { kind: 'inclusion' })
  expect([ctx.screen.value, ctx.areas.layer.value]).toEqual(['plan', 'fence'])
  ctx.areas.clickAt({ lat: 1, lon: 1 }, 0)
  expect(registry.availability('fence.write')).toMatchObject({ enabled: false, reasonKey: 'plan.area.unsound' })
  ctx.areas.clickAt({ lat: 2, lon: 1 }, 0)
  ctx.areas.clickAt({ lat: 2, lon: 2 }, 0)
  await registry.invoke('area.done')
  await registry.invoke('fence.write')
  expect(asked).toEqual([])
  expect(ctx.calls.map(call => call.name)).toEqual(['missionWrite'])
  expect(ctx.pushed.map(toast => toast.id)).toEqual(['plan.area.writeDone.fence'])
})

it('asks before it writes nothing, and before it writes to an armed vehicle', async () => {
  const empty = connected()
  await empty.registry.invoke('rally.write')
  expect(empty.asked).toMatchObject([{ bodyKey: 'plan.area.confirm.empty', hold: false }])
  const armed = connected(true)
  await armed.registry.invoke('fence.write')
  expect(armed.asked).toMatchObject([{ bodyKey: 'plan.area.confirm.armed', hold: true }])
})

it('reads into the planner, and takes it back with Undo', async () => {
  const { ctx, registry } = connected()
  ctx.areas.change({ rally: [{ lat: 1, lon: 2, alt: 3 }] })
  await registry.invoke('rally.read')
  expect(ctx.areas.areas.value.rally).toEqual([])
  expect(ctx.areas.layer.value).toBe('rally')
  await registry.invoke('mission.undo')
  expect(ctx.areas.areas.value.rally).toHaveLength(1)
  await registry.invoke('area.clear')
  expect(ctx.areas.areas.value.rally).toEqual([])
})

it('puts the place a plane that broke a fence goes to', async () => {
  const { ctx, registry } = connected()
  await registry.invoke('fence.return')
  ctx.areas.clickAt({ lat: 1, lon: 2 }, 0)
  expect([ctx.areas.areas.value.returnPoint, ctx.areas.drawing.value]).toEqual([{ lat: 1, lon: 2 }, null])
})

it('stops a transfer', async () => {
  const { ctx, registry } = connected()
  expect(registry.availability('mission.stop')).toMatchObject({ reasonKey: 'mission.noTransfer' })
  ctx.mission.progress.value = { stage: 'read', done: 0, total: 0 }
  await registry.invoke('mission.stop')
  expect(ctx.calls.map(call => call.name)).toEqual(['missionStop'])
})
