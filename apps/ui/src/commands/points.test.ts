// Points of interest, and the ground where the map is pressed.
import { expect, it } from 'vitest'
import { POINT_CHOICES } from './points'
import { connectTo, heard, testContext, testRegistry } from './testing'

it('marks a point where the map is pressed, saves it and opens it again', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  ctx.pressed.value = { lat: 52, lon: 21 }
  await registry.invoke('point.add', { name: 'Well' })
  expect((await POINT_CHOICES['point.remove']!(ctx)).point).toEqual([{ value: '0', label: 'Well' }])
  await registry.invoke('point.save')
  await registry.invoke('point.remove', { point: '0' })
  expect(ctx.points.value).toEqual([])
  ctx.chosenFile.value = ctx.saved[0]!.text
  await registry.invoke('point.open')
  expect(ctx.points.value).toEqual([{ name: 'Well', lat: 52, lon: 21 }])
  ctx.chosenFile.value = 'nothing'
  await registry.invoke('point.open')
  expect(ctx.pushed).toHaveLength(1)
})

it('puts home, and the origin, on the ground where the map is pressed', async () => {
  const ctx = testContext()
  connectTo(ctx, heard(false))
  const { registry, asked } = testRegistry(ctx)
  ctx.pressed.value = { lat: 52, lon: 21 }
  ctx.tools.ground.heights = () => Promise.resolve([110])
  await registry.invoke('vehicle.homeThere')
  await registry.invoke('vehicle.origin')
  expect(ctx.calls.filter(({ name }) => name === 'act').map(({ param }) => param)).toEqual([
    { do: 'home', lat: 52, lon: 21, alt: 110 }, { do: 'origin', lat: 52, lon: 21, alt: 110 },
  ])
  expect(asked).toHaveLength(2)
  ctx.tools.ground.heights = () => Promise.resolve([null])
  await registry.invoke('vehicle.homeThere')
  expect(ctx.pushed).toHaveLength(1)
})
