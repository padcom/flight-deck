import { expect, it } from 'vitest'
import { testContext, testRegistry } from './testing'

it('puts files over the maps, and takes them away', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  expect(registry.availability('layer.remove')).toMatchObject({ reasonKey: 'plan.reason.noLayers' })
  ctx.chosenMany.push(new File(['1 2\n3 4\n5 6\n'], 'a.poly'))
  await registry.invoke('layer.add')
  await registry.invoke('layer.noFly')
  expect(ctx.layers.value).toMatchObject([{ name: 'a.poly', noFly: false }, { noFly: true, shapes: [{ closed: true }] }])
  await registry.invoke('layer.remove', { layer: '0' })
  expect(ctx.layers.value.map(({ noFly }) => noFly)).toEqual([true])
  ctx.chosenMany[0] = new File([''], 'a.shp')
  await registry.invoke('layer.add')
  expect(ctx.pushed).toMatchObject([{ severity: 'error' }])
})

it('puts a picture of the ground under them', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  await registry.invoke('layer.picture')
  ctx.chosenBytes.value = { name: 'a.tif', data: new Uint8Array(4) }
  ctx.outcome.value = null as never
  await registry.invoke('layer.picture')
  expect(ctx.pushed).toMatchObject([{ severity: 'error' }])
  const corners = [{ lat: 1, lon: 2 }, { lat: 1, lon: 3 }, { lat: 0, lon: 2 }]
  ctx.outcome.value = { width: 1, height: 1, pixels: new Uint8Array(4), corners } as never
  await registry.invoke('layer.picture')
  expect(ctx.tools.ground.shown.value).toEqual(corners)
  await registry.invoke('layer.remove', { layer: '0' })
  expect(ctx.tools.ground.pictures.value).toEqual([])
})
