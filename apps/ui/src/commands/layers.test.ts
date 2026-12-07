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
