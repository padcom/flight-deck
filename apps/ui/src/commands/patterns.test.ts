// The commands of the patterns made on the map, and those that move the mission.
import { expect, it } from 'vitest'
import { SURVEY_DEFAULTS } from './survey'
import { type TestContext, testContext, testRegistry } from './testing'

const HERE = { lat: 52, lon: 21 }
const POLYGON = [{ lat: 52, lon: 21 }, { lat: 52.001, lon: 21 }, { lat: 52.001, lon: 21.001 }, { lat: 52, lon: 21.001 }]

/**
 * The mission's commands.
 *
 * @param ctx the context
 * @returns them
 */
function commands(ctx: TestContext): number[] {
  return ctx.plan.plan.value.items.map(({ command }) => command)
}

/**
 * Selects the first item of a command.
 *
 * @param ctx the context
 * @param command the command
 */
function select(ctx: TestContext, command: number): void {
  ctx.plan.select(ctx.plan.plan.value.items.find(item => item.command === command)!.id)
}

it('plans a landing where the map is clicked, in place of the return, and changes it later', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  ctx.plan.addAt(52.01, 21)
  ctx.plan.add(20)
  await registry.invoke('pattern.landing')
  expect(registry.availability('pattern.put')).toMatchObject({ reasonKey: 'plan.pattern.click' })
  ctx.patterns.putAt(HERE)
  expect(ctx.patterns.handles.value.map(({ grip }) => grip)).toEqual([false, true])
  ctx.patterns.move(1, { lat: 51.99, lon: 21 })
  expect(ctx.patterns.draft.value!.values.heading).toBe(0)
  await registry.invoke('pattern.put')
  expect(commands(ctx)).toEqual([16, 31, 21])
  await registry.invoke('mission.add')
  select(ctx, 21)
  await registry.invoke('pattern.change')
  ctx.patterns.set({ ...ctx.patterns.draft.value!.values, circle: 0, altitude: 60, returns: 1 })
  ctx.patterns.move(0, { lat: 52.005, lon: 21 })
  await registry.invoke('pattern.put')
  expect(commands(ctx)).toEqual([16, 189, 16, 16, 21, 16])
  expect(ctx.plan.plan.value.items[4]).toMatchObject({ lat: 52.005 })
  await registry.invoke('mission.undo')
  await registry.invoke('mission.undo')
  await registry.invoke('mission.undo')
  expect(commands(ctx)).toEqual([16, 20])
})

it('begins where the map is pressed, and is given up', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  expect(registry.availability('pattern.cancel')).toMatchObject({ enabled: false })
  ctx.pressed.value = HERE
  await registry.invoke('pattern.square', { here: true })
  expect(ctx.patterns.items.value).toHaveLength(15)
  await registry.invoke('pattern.cancel')
  expect([ctx.patterns.draft.value, ctx.patterns.items.value]).toEqual([null, []])
})

it('scans what the polygon goes round, if that is safe', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  expect(registry.availability('pattern.structure')).toMatchObject({ reasonKey: 'plan.reason.noPolygon' })
  ctx.areas.change({ polygon: POLYGON })
  await registry.invoke('pattern.structure')
  ctx.patterns.move(2, { lat: 52.0001, lon: 21.0001 })
  ctx.patterns.set({ ...ctx.patterns.draft.value!.values, distance: 200 })
  expect(ctx.patterns.items.value === null).toBe(!registry.availability('pattern.put')!.enabled)
  ctx.patterns.move(2, POLYGON[2]!)
  ctx.patterns.set({ ...ctx.patterns.draft.value!.values, distance: 10 })
  await registry.invoke('pattern.put')
  expect([commands(ctx)[0], commands(ctx).at(-1)]).toEqual([22, 20])
})

it('changes one of two surveys', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  ctx.areas.change({ polygon: POLYGON })
  await registry.invoke('survey.grid', SURVEY_DEFAULTS['survey.grid']!)
  ctx.areas.layer.value = 'polygon'
  await registry.invoke('area.clear')
  ctx.areas.change({ polygon: POLYGON.map(({ lat, lon }) => ({ lat: lat + 1, lon })) })
  await registry.invoke('survey.grid', SURVEY_DEFAULTS['survey.grid']!)
  expect(commands(ctx).filter(command => command === 22)).toHaveLength(2)
  select(ctx, 22)
  await registry.invoke('pattern.change')
  expect([ctx.areas.areas.value.polygon, ctx.areas.layer.value]).toEqual([POLYGON, 'polygon'])
  await registry.invoke('survey.grid', { ...SURVEY_DEFAULTS['survey.grid'], altitude: 77 })
  expect(ctx.plan.plan.value.items.filter(({ command }) => command === 22).map(({ alt }) => alt)).toEqual([77, 50])
})

it('turns the mission and takes it elsewhere; its patterns are plain items then', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  expect(registry.availability('mission.rotate')).toMatchObject({ reasonKey: 'plan.reason.empty' })
  ctx.pressed.value = HERE
  await registry.invoke('pattern.sector', { here: true })
  await registry.invoke('pattern.put')
  select(ctx, 16)
  expect(registry.availability('pattern.change')).toMatchObject({ enabled: true })
  const before = ctx.plan.plan.value.items[2]!.lat!
  await registry.invoke('mission.rotate', { angle: 90 })
  const [centre, rim] = ctx.plan.plan.value.items.slice(1)
  expect([centre!.lat, before > 52.002, Math.abs(rim!.lat! - 52) < 1e-6, rim!.lon! > 21.003]).toEqual([52, true, true, true])
  expect(registry.availability('pattern.change')).toMatchObject({ reasonKey: 'plan.reason.noPattern' })
  ctx.pressed.value = { lat: 40, lon: 10 }
  await registry.invoke('mission.moveHere')
  expect(ctx.plan.plan.value.items[1]).toMatchObject({ lat: 40, lon: 10 })
  ctx.plan.select(null)
  await registry.invoke('mission.rotate', { angle: 360 })
  expect(ctx.plan.plan.value.items[1]!.lat).toBeCloseTo(40, 6)
})
