// The Actions view's layout and its commands: the first groups, groups added, named, moved and taken out, actions added with
// their values and names, changed, moved and taken out, the first layout put back, and what is kept.
import { expect, it } from 'vitest'
import { DEFAULT_GROUPS, readGroups } from '../flight/actionsLayout'
import { argsOf } from './actionsTab'
import { connectTo, heard, testContext, testRegistry } from './testing'

/**
 * The catalogue over a test context.
 *
 * @returns the context, the registry, and the ids of the groups
 */
function rig() {
  const ctx = testContext()

  return { ctx, ...testRegistry(ctx), ids: () => ctx.actions.groups.value.map(group => group.id) }
}

it('begins as Mission Planner\'s Actions tab, and goes to its page', async () => {
  const { ctx, registry, ids } = rig()
  expect(ids()).toEqual(['arming', 'modes', 'mission', 'flying', 'ground', 'more'])
  expect(ctx.actions.groups.value[1]!.items.at(-1)).toEqual({ command: 'vehicle.mode' })
  await registry.invoke('actions.configure')
  expect([ctx.screen.value, ctx.page.value]).toEqual(['config', 'config.actions'])
  await expect(registry.invoke('actions.reset')).resolves.toMatchObject({ status: 'disabled' })
})

it('adds, names, moves and takes out groups, and asks before a group with actions goes', async () => {
  const { ctx, registry, asked, ids } = rig()
  await registry.invoke('actions.group.add', { title: ' Camera ' })
  expect(ctx.actions.groups.value.at(-1)).toEqual({ id: 'group-7', title: 'Camera', items: [] })
  await expect(registry.invoke('actions.group.add', { title: '  ' })).resolves.toMatchObject({ status: 'invalid' })
  await registry.invoke('actions.group.rename', { group: 'arming', title: 'Go' })
  await registry.invoke('actions.group.move', { group: 'group-7', to: 0 })
  expect(ids().slice(0, 2)).toEqual(['group-7', 'arming'])
  await registry.invoke('actions.group.remove', { group: 'group-7' })
  expect(asked).toEqual([])
  await registry.invoke('actions.group.remove', { group: 'arming' })
  expect(asked).toHaveLength(1)
  expect(ids()).toEqual(['modes', 'mission', 'flying', 'ground', 'more'])
  await expect(registry.invoke('actions.group.rename', { group: 'arming', title: 'x' }))
    .resolves.toMatchObject({ status: 'disabled' })
})

it('adds an action that asks for its values, or runs with fixed ones, and names its button', async () => {
  const { ctx, registry } = rig()
  const id = ctx.actions.addGroup('Mine')
  const items = () => ctx.actions.groups.value.find(group => group.id === id)!.items
  await registry.invoke('actions.add', { group: id, command: 'vehicle.altitude.ask', label: '' })
  await registry.invoke('actions.add', { group: id, command: 'vehicle.altitude', args: '{"alt":50}', label: ' Up to 50 ' })
  expect(items()).toEqual([
    { command: 'vehicle.altitude.ask' }, { command: 'vehicle.altitude', args: { alt: 50 }, label: 'Up to 50' },
  ])
  const wrong = [
    { command: 'vehicle.altitude', args: '{"alt":-5}' }, { command: 'nothing' }, { command: 'map.clearTrack', args: '[1]' },
  ]
  for (const args of wrong) {
    // eslint-disable-next-line no-await-in-loop -- one after the other
    await expect(registry.invoke('actions.add', { group: id, ...args })).resolves.toMatchObject({ status: 'disabled' })
  }
  await registry.invoke('actions.change', { group: id, at: 0, command: 'vehicle.altitude', args: '{"alt":20}', label: '' })
  expect(items()[0]).toEqual({ command: 'vehicle.altitude', args: { alt: 20 } })
})

it('keeps a flight mode\'s button for the kind of vehicle whose mode it is', async () => {
  const { ctx, registry } = rig()
  connectTo(ctx, { ...heard(false), heartbeat: { ...heard(false).heartbeat!, type: 1 } })
  await registry.invoke('actions.add', { group: 'modes', command: 'vehicle.mode', args: '{"mode":5}' })
  expect(ctx.actions.groups.value[1]!.items.at(-1)).toEqual({ command: 'vehicle.mode', args: { mode: 5 }, family: 'plane' })
})

it('moves an action within its group and to another, takes one out, and puts the first layout back', async () => {
  const { ctx, registry, asked } = rig()
  const commands = (group: number) => ctx.actions.groups.value[group]!.items.map(item => item.command)
  await registry.invoke('actions.move', { group: 'arming', at: 0, to: 'arming', toAt: 1 })
  expect(commands(0)).toEqual(['vehicle.disarm', 'vehicle.arm', 'vehicle.takeoff.ask'])
  await registry.invoke('actions.move', { group: 'arming', at: 2, to: 'mission', toAt: 0 })
  expect([commands(0).length, commands(2)[0]]).toEqual([2, 'vehicle.takeoff.ask'])
  await registry.invoke('actions.remove', { group: 'arming', at: 1 })
  expect(commands(0)).toEqual(['vehicle.disarm'])
  await expect(registry.invoke('actions.remove', { group: 'arming', at: 5 })).resolves.toMatchObject({ status: 'disabled' })
  await registry.invoke('actions.reset')
  expect([asked.length, ctx.actions.groups.value]).toEqual([1, DEFAULT_GROUPS])
})

it('reads the values of an action, and a kept layout only when it is one', () => {
  expect([argsOf(undefined), argsOf('{"a":1,"b":"x"}'), argsOf('{"a":{}}'), argsOf('nope')])
    .toEqual([{}, { a: 1, b: 'x' }, undefined, undefined])
  const group = { id: 'mine', title: 'Mine', items: [{ command: 'vehicle.arm', label: 'Go', extra: 1 }, { command: 3 }] }
  expect(readGroups([group])).toEqual([{ id: 'mine', title: 'Mine', items: [{ command: 'vehicle.arm', label: 'Go' }] }])
  expect(readGroups([{ id: 'mine', title: null, items: [] }])).toBeUndefined()
  expect(readGroups([group, group])).toBeUndefined()
  expect(readGroups({})).toBeUndefined()
})
