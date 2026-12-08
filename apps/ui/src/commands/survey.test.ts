// The commands that make missions, and take shapes from files.
import { expect, it } from 'vitest'
import { SURVEY_DEFAULTS } from './survey'
import { connectTo, heard, testContext, testRegistry } from './testing'

const POLYGON = [{ lat: 52, lon: 21 }, { lat: 52.001, lon: 21 }, { lat: 52.001, lon: 21.001 }, { lat: 52, lon: 21.001 }]

/**
 * The commands with a polygon drawn.
 *
 * @returns the context and the registry
 */
function drawn() {
  const ctx = testContext()
  ctx.areas.change({ polygon: POLYGON })

  return { ctx, ...testRegistry(ctx) }
}

it('makes a survey of the polygon, by metres or for a camera', async () => {
  const { ctx, registry } = drawn()
  await registry.invoke('survey.grid', SURVEY_DEFAULTS['survey.grid']!)
  const commands = ctx.plan.plan.value.items.map(item => item.command)
  expect([commands[0], commands.at(-1), ctx.screen.value]).toEqual([22, 20, 'plan'])
  await registry.invoke('survey.camera', SURVEY_DEFAULTS['survey.camera']!)
  expect(ctx.plan.plan.value.items.filter(item => item.command === 206)).toHaveLength(2)
  await registry.invoke('mission.undo')
  expect(ctx.plan.plan.value.items).toHaveLength(commands.length)
})

it('needs a polygon, and not more items than fit', async () => {
  const none = testContext()
  expect(testRegistry(none).registry.availability('survey.grid')).toMatchObject({ reasonKey: 'plan.reason.noPolygon' })
  const { ctx, registry } = drawn()
  ctx.areas.change({ polygon: POLYGON.map(({ lat, lon }) => ({ lat: 52 + (lat - 52) * 100, lon })) })
  await registry.invoke('survey.grid', { ...SURVEY_DEFAULTS['survey.grid'], spacing: 1, angle: 90 })
  expect(ctx.plan.plan.value.items).toEqual([])
  expect(ctx.pushed).toHaveLength(1)
})

it('makes a circle round the vehicle, turns the mission round and sets its altitudes', async () => {
  const { ctx, registry } = drawn()
  expect(registry.availability('mission.circle')).toMatchObject({ reasonKey: 'plan.reason.noCentre' })
  const position = { lat: 52, lon: 21, altMsl: 0, altRel: 0, vn: 0, ve: 0, vd: 0, heading: 0, at: 0 }
  connectTo(ctx, { ...heard(false), position })
  await registry.invoke('mission.circle', { radius: 50, points: 4, start: 0, altitude: 30, clockwise: true })
  const before = ctx.plan.plan.value.items.map(item => item.lon)
  expect(before).toHaveLength(5)
  await registry.invoke('mission.reverse')
  expect(ctx.plan.plan.value.items.map(item => item.lon)).toEqual(before.toReversed())
  await registry.invoke('mission.altitudes', { altitude: 77 })
  expect(new Set(ctx.plan.plan.value.items.map(item => item.alt))).toEqual(new Set([77]))
})

it('takes a polygon and a route from files, and says what is wrong with one', async () => {
  const { ctx, registry } = drawn()
  ctx.chosenBytes.value = { name: 'a.poly', data: new TextEncoder().encode('1 2\n3 4\n5 6\n') }
  await registry.invoke('polygon.import')
  expect(ctx.areas.areas.value.polygon).toHaveLength(3)
  await registry.invoke('polygon.toFence')
  expect(ctx.areas.areas.value.fences).toHaveLength(1)
  await registry.invoke('mission.import')
  expect(ctx.plan.plan.value.items).toHaveLength(3)
  await registry.invoke('polygon.save')
  expect(ctx.saved[0]!.text).toContain('3 4')
  ctx.chosenBytes.value = { name: 'a.kml', data: new Uint8Array() }
  await registry.invoke('polygon.import')
  expect(ctx.pushed).toMatchObject([{ severity: 'error' }])
})

it('makes a survey again in place of the one before, and keeps it in a file', async () => {
  const { ctx, registry } = drawn()
  await registry.invoke('mission.add')
  await registry.invoke('survey.grid', SURVEY_DEFAULTS['survey.grid']!)
  await registry.invoke('survey.grid', { ...SURVEY_DEFAULTS['survey.grid'], altitude: 60 })
  expect(ctx.plan.plan.value.items.filter(item => item.command === 22)).toMatchObject([{ alt: 60 }])
  await registry.invoke('survey.save')
  ctx.areas.change({ polygon: [] })
  ctx.chosenFile.value = ctx.saved[0]!.text
  await registry.invoke('survey.open')
  expect(ctx.areas.areas.value.polygon).toEqual(POLYGON)
  ctx.chosenFile.value = 'no'
  await registry.invoke('survey.open')
  expect(ctx.pushed).toMatchObject([{ severity: 'error' }])
})

it('makes climbing splines, pictures all round, and letters', async () => {
  const { ctx, registry } = drawn()
  const position = { lat: 52, lon: 21, altMsl: 0, altRel: 0, vn: 0, ve: 0, vd: 0, heading: 0, at: 0 }
  connectTo(ctx, { ...heard(false), position })

  for (const id of ['mission.splineCircle', 'mission.circleSurvey', 'mission.text']) {
    // eslint-disable-next-line no-await-in-loop -- one after another
    await registry.invoke(id, { ...SURVEY_DEFAULTS[id], ...id === 'mission.text' ? { text: 'HI' } : {} })
  }
  const commands = ctx.plan.plan.value.items.map(item => item.command)
  expect([82, 203, 16].map(command => commands.filter(one => one === command).length)).toEqual([17, 36, 44])
})

it('makes the polygon of the mission, and larger', async () => {
  const { ctx, registry } = drawn()
  await registry.invoke('polygon.grow', { by: 10 })
  expect(ctx.areas.areas.value.polygon[0]!.lat).toBeLessThan(52)
  const before = ctx.areas.areas.value.polygon
  await registry.invoke('polygon.grow', { by: -100 })
  expect([ctx.areas.areas.value.polygon, ctx.pushed.length]).toEqual([before, 1])
  POLYGON.forEach(({ lat, lon }) => ctx.plan.addAt(lat, lon))
  await registry.invoke('polygon.ofMission')
  expect(ctx.areas.areas.value.polygon).toEqual(POLYGON)
})

it('makes a survey of a wall, and again in its place', async () => {
  const { ctx, registry } = drawn()
  await registry.invoke('survey.facade', SURVEY_DEFAULTS['survey.facade']!)
  const before = ctx.plan.plan.value.items.length
  await registry.invoke('survey.facade', { ...SURVEY_DEFAULTS['survey.facade'], benches: 2 })
  const items = ctx.plan.plan.value.items.map(({ command }) => command)
  expect([items[0], items.at(-1), items.filter(command => command === 22).length]).toEqual([22, 20, 1])
  expect(items.length).toBeGreaterThan(before)
})
