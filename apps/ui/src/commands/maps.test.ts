import { expect, it } from 'vitest'
import { testContext, testRegistry } from './testing'

it('takes the maps to a place, home and the mission', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  expect([registry.availability('map.toHome'), registry.availability('map.toMission')].map(one => one?.enabled))
    .toEqual([false, false])
  await registry.invoke('map.goTo', { place: '52.5, 21.25' })
  expect(ctx.tools.ground.shown.value).toEqual([{ lat: 52.5, lon: 21.25 }])
  ctx.outcome.value = [{ name: 'A town', lat: 1, lon: 2 }] as never
  await registry.invoke('map.goTo', { place: 'town' })
  expect(ctx.tools.ground.shown.value).toEqual([{ lat: 1, lon: 2 }])
  ctx.outcome.value = [] as never
  await registry.invoke('map.goTo', { place: 'nowhere' })
  expect(ctx.pushed).toMatchObject([{ text: '52.5, 21.25' }, { text: 'A town' }, { severity: 'error' }])
  ctx.plan.home.value = { lat: 3, lon: 4, alt: 0 }
  await registry.invoke('map.toHome')
  expect(ctx.tools.ground.shown.value).toEqual([{ lat: 3, lon: 4 }])
  ctx.plan.addAt(5, 6)
  await registry.invoke('map.toMission')
  expect(ctx.tools.ground.shown.value).toEqual([{ lat: 5, lon: 6 }])
})

it('chooses a map of a server', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  ctx.outcome.value = [] as never
  await registry.invoke('map.service', { url: 'x' })
  expect(registry.availability('map.layer')?.enabled).toBe(false)
  ctx.outcome.value = [{ name: 'Map', template: 'https://t/{z}' }] as never
  await registry.invoke('map.service', { url: 'x' })
  expect(ctx.pushed.map(({ severity }) => severity)).toEqual(['error', 'success'])
  await registry.invoke('map.layer', { layer: 'https://t/{z}' })
  const { mapUrl, mapSource } = ctx.preferences.settings
  expect([mapUrl.value, mapSource.value]).toEqual(['https://t/{z}', 'custom'])
})
