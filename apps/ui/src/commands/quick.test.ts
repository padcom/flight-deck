// The Quick view's commands: the value of a cell, how many cells there are, the first layout, and what is kept.
import { nextTick } from 'vue'
import { expect, it } from 'vitest'
import { createQuickState } from '../flight/quick'
import { currentOf } from './index'
import { testContext, testRegistry } from './testing'

/**
 * The catalogue over a test context.
 *
 * @returns the context, the registry, and the values shown
 */
function rig() {
  const ctx = testContext()

  return { ctx, ...testRegistry(ctx), ids: () => ctx.quick.cells.value.map(field => field.id) }
}

/**
 * A storage that holds a text under every key.
 *
 * @param text the text
 * @returns the storage
 */
const holding = (text: string | null) => ({ getItem: () => text, setItem: () => undefined, removeItem: () => undefined })

it('begins as Mission Planner\'s: two columns of three', () => {
  const { ctx, ids } = rig()
  expect(ctx.quick.layout.value).toMatchObject({ columns: 2, rows: 3 })
  expect(ids()).toEqual(['altitude', 'groundspeed', 'wpDist', 'yaw', 'climb', 'toHome'])
})

it('asks what a cell is to show, on Flight Data\'s Quick tab, and shows it', async () => {
  const { ctx, registry, ids } = rig()
  ctx.screen.value = 'config'
  ctx.quick.tab.value = 'messages'
  await registry.invoke('quick.choose', { cell: 1 })
  expect([ctx.screen.value, ctx.quick.tab.value, ctx.quick.choosing.value]).toEqual(['flight', 'quick', 1])
  await registry.invoke('quick.set', { cell: 1, field: 'voltage' })
  expect(ids()).toEqual(['altitude', 'voltage', 'wpDist', 'yaw', 'climb', 'toHome'])
  await expect(registry.invoke('quick.set', { cell: 6, field: 'voltage' })).resolves.toMatchObject({ status: 'disabled' })
  await expect(registry.invoke('quick.set', { cell: 1, field: 'nothing' })).resolves.toMatchObject({ status: 'disabled' })
})

it('sets how many cells there are, and keeps the values of those that are gone for when they are back', async () => {
  const { ctx, registry, ids } = rig()
  await registry.invoke('quick.set', { cell: 5, field: 'satellites' })
  await registry.invoke('quick.size', { columns: 1, rows: 2 })
  expect(ids()).toEqual(['altitude', 'groundspeed'])
  await registry.invoke('quick.set', { cell: 0, field: 'power' })
  expect(currentOf(registry.get('quick.size')!, ctx)).toEqual({ columns: 1, rows: 2 })
  await registry.invoke('quick.size', { columns: 2, rows: 3 })
  expect(ids()).toEqual(['power', 'groundspeed', 'wpDist', 'yaw', 'climb', 'satellites'])
  await expect(registry.invoke('quick.size', { columns: 7, rows: 1 })).resolves.toMatchObject({ status: 'invalid' })
  await registry.invoke('quick.reset')
  expect(ids()).toEqual(['altitude', 'groundspeed', 'wpDist', 'yaw', 'climb', 'toHome'])
})

it('shows in new cells what no other cell shows', async () => {
  const { registry, ids } = rig()
  await registry.invoke('quick.set', { cell: 0, field: 'voltage' })
  await registry.invoke('quick.size', { columns: 6, rows: 10 })
  expect(ids().slice(0, 8)).toEqual(['voltage', 'groundspeed', 'wpDist', 'yaw', 'climb', 'toHome', 'altitude', 'battery'])
  expect(new Set(ids()).size).toBe(60)
})

it('keeps the layout, and begins again from one that is no good', async () => {
  const { ctx, registry } = rig()
  await registry.invoke('quick.size', { columns: 3, rows: 1 })
  await registry.invoke('quick.set', { cell: 2, field: 'hdop' })
  await nextTick()
  const kept = createQuickState(holding(ctx.stored['flight-deck:quick']!))
  expect(kept.cells.value.map(field => field.id)).toEqual(['altitude', 'groundspeed', 'hdop'])

  for (const bad of [null, 'x', '7', 'null', '{"columns":0,"rows":3,"fields":[]}', '{"columns":2,"rows":3}']) {
    expect(createQuickState(holding(bad)).cells.value).toHaveLength(6)
  }
  const unknown = createQuickState(holding('{"columns":1,"rows":1,"fields":["gone"]}'))
  expect(unknown.cells.value.map(field => field.id)).toEqual(['altitude'])
})
