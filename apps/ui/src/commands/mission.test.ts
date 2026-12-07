// The Flight Planner's commands: the mission comes in and goes out, edits are taken back, and each says why it can't run.
import { expect, it } from 'vitest'
import { connectTo, heard, testContext, testRegistry } from './testing'

const FILE = 'QGC WPL 110\n0\t1\t0\t16\t0\t0\t0\t0\t52\t21\t100\t1\n'
  + '1\t0\t3\t22\t0\t0\t0\t0\t0\t0\t10\t1\n2\t0\t3\t16\t0\t0\t0\t0\t52.1\t21.1\t30\t1\n'

/**
 * The Flight Planner with an opened file, connected to a vehicle.
 *
 * @param armed whether the vehicle is armed
 * @param answer the answer to every confirmation
 * @returns the context and the registry
 */
async function opened(armed = false, answer = true) {
  const ctx = testContext()
  const { registry, asked } = testRegistry(ctx, answer)
  connectTo(ctx, heard(armed))
  ctx.chosenFile.value = FILE
  await registry.invoke('mission.load')

  return { ctx, registry, asked, items: () => ctx.plan.plan.value.items }
}

it('opens a file on the Flight Planner, and takes it back with Undo', async () => {
  const { ctx, registry, items } = await opened()
  expect(ctx.screen.value).toBe('plan')
  expect(items()).toMatchObject([{ command: 22, alt: 10 }, { command: 16, lat: 52.1, lon: 21.1, alt: 30 }])
  await registry.invoke('mission.undo')
  expect(items()).toEqual([])
  await registry.invoke('mission.redo')
  expect(items()).toHaveLength(2)
})

it('says what is wrong with a file, and keeps the mission there is', async () => {
  const { ctx, registry, items } = await opened()
  ctx.chosenFile.value = 'FENCE_RADIUS,300'
  await registry.invoke('mission.load')
  ctx.chosenFile.value = `${FILE}3\t0\toops`
  await registry.invoke('mission.load')
  expect(ctx.pushed.slice(-2).map(toast => toast.text)).toEqual(['mission.notAFile', 'mission.badLine {"line":5}'])
  expect(items()).toHaveLength(2)
})

it('saves the file it opened, with the vehicle\'s home', async () => {
  const { ctx, registry } = await opened()
  ctx.vehicle.state.value = { ...heard(false), home: { lat: 52, lon: 21, alt: 100, at: 0 } }
  await registry.invoke('mission.save')
  expect(ctx.saved).toMatchObject([{ name: expect.stringMatching(/^mission-.*\.waypoints$/u), text: FILE }])
})

it('writes the mission without asking while disarmed, and asks to hold while armed', async () => {
  const disarmed = await opened()
  await disarmed.registry.invoke('mission.write')
  expect(disarmed.asked).toEqual([])
  expect(disarmed.ctx.calls.at(-1)).toMatchObject({ name: 'missionWrite', param: [{ command: 22 }, { x: 521000000 }] })
  const armed = await opened(true, false)
  await expect(armed.registry.invoke('mission.write')).resolves.toEqual({ status: 'cancelled' })
  expect(armed.asked).toMatchObject([{ hold: true }])
  expect(armed.ctx.calls).toEqual([])
})

it('does not write a mission with an error, or none', async () => {
  const { ctx, registry, items } = await opened()
  ctx.plan.update(items()[0]!.id, { alt: -1 })
  await expect(registry.invoke('mission.write')).resolves.toMatchObject({ reasonKey: 'plan.reason.errors' })
  await registry.invoke('mission.clear')
  await expect(registry.invoke('mission.write')).resolves.toMatchObject({ reasonKey: 'plan.reason.empty' })
})

it('reads the vehicle\'s mission, and keeps what there was when it can\'t', async () => {
  const { ctx, registry, items } = await opened()
  ctx.outcome.value = { ok: false, reasonKey: 'mission.refused' }
  await registry.invoke('mission.read')
  expect(items()).toHaveLength(2)
  expect(ctx.pushed.at(-1)).toMatchObject({ severity: 'error' })
  ctx.outcome.value = { ok: true }
  await registry.invoke('mission.read')
  expect(items()).toMatchObject([{ command: 16, lat: 52, lon: 21, alt: 20 }])
})

it('adds, copies, moves and deletes items', async () => {
  const { ctx, registry, items } = await opened()
  await expect(registry.invoke('mission.delete')).resolves.toMatchObject({ reasonKey: 'plan.reason.noItemSelected' })
  ctx.plan.select(items()[0]!.id)
  await expect(registry.invoke('mission.moveUp')).resolves.toMatchObject({ reasonKey: 'plan.reason.cannotMove' })
  await registry.invoke('mission.moveDown')
  expect(items().map(item => item.command)).toEqual([16, 22])
  await registry.invoke('mission.duplicate')
  await registry.invoke('mission.add')
  expect(items().map(item => item.command)).toEqual([16, 22, 22, 16])
  await registry.invoke('mission.delete')
  expect(items()).toHaveLength(3)
  expect(new Set(items().map(item => item.id)).size).toBe(3)
})

it('makes an item another command where it is', async () => {
  const { ctx, items } = await opened()
  ctx.plan.changeCommand(items()[1]!.id, 19)
  expect(items()[1]).toMatchObject({ command: 19, lat: 52.1, alt: 30, p1: 30 })
  ctx.plan.undo()
  expect(items()[1]).toMatchObject({ command: 16, p1: 0 })
})

it('clears the vehicle\'s mission once it is confirmed, and adds a command by its number', async () => {
  const { ctx, registry, asked, items } = await opened()
  await registry.invoke('mission.clearVehicle')
  expect(asked).toHaveLength(1)
  expect(ctx.calls.at(-1)).toEqual({ name: 'missionWrite', param: [] })
  expect(items()).toHaveLength(2)
  await registry.invoke('mission.addNumber', { command: 42000 })
  expect(items().at(-1)).toMatchObject({ command: 42000 })
})

it('adds an item where the map is pressed, in the altitude mode of new ones', async () => {
  const { ctx, registry, items } = await opened()
  await expect(registry.invoke('mission.addHere', { command: 21 })).resolves.toMatchObject({ status: 'disabled' })
  ctx.pressed.value = { lat: 52.5, lon: 21.5 }
  ctx.plan.plan.value.defaults.frame = 10
  await registry.invoke('mission.addHere', { command: 82 })
  await registry.invoke('mission.addHere', { command: 20 })
  expect(items().slice(2))
    .toMatchObject([{ command: 82, lat: 52.5, lon: 21.5, frame: 10 }, { command: 20, lat: null, lon: null }])
  ctx.areas.layer.value = 'fence'
  await expect(registry.invoke('mission.addHere', { command: 21 })).resolves.toMatchObject({ status: 'disabled' })
})

it('saves the home that is planned, when no vehicle says where it is', async () => {
  const { ctx, registry } = await opened()
  ctx.tools.ground.heights = () => Promise.resolve([123])
  ctx.pressed.value = { lat: 50, lon: 20 }
  await registry.invoke('mission.planHome')
  expect(ctx.plan.home.value).toEqual({ lat: 50, lon: 20, alt: 123 })
  ctx.vehicle.state.value = { ...heard(false), home: null }
  await registry.invoke('mission.save')
  expect(ctx.saved.at(-1)!.text.split('\n')[1]).toContain('\t50\t20\t')
})

it('opens the plan it saves, and adds a file to the mission', async () => {
  const { ctx, registry, items } = await opened()
  ctx.areas.change({ rally: [{ lat: 1, lon: 2, alt: 3 }] })
  await registry.invoke('mission.savePlan')
  const before = items().map(({ command, lat }) => [command, lat])
  ctx.areas.change({ rally: [] })
  ctx.chosenFile.value = ctx.saved[0]!.text
  await registry.invoke('mission.load')
  expect(items().map(({ command, lat }) => [command, lat])).toEqual(before)
  expect(ctx.areas.areas.value.rally).toHaveLength(1)
  await registry.invoke('mission.append')
  expect(items()).toHaveLength(4)
})
