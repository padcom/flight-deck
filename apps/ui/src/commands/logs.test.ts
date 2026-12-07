// The commands of the logs.
import { expect, it } from 'vitest'
import { connectTo, heard, testContext, testRegistry } from './testing'

const LOG = {
  name: 'a.bin', seconds: 9, beginsAt: null, skipped: 0, tables: [], modes: [], notes: [], texts: [], params: [], track: [],
  tracks: [],
  findings: [], compasses: [],
}

it('graphs an expression once, takes it away, and shows part of the time', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  const { logs } = ctx.tools
  expect(registry.availability('log.plot', { expression: 'ATT.Roll' })).toMatchObject({ reasonKey: 'logs.reason.none' })
  logs.log.value = LOG
  await registry.invoke('log.plot', { expression: 'ATT.Roll' })
  await registry.invoke('log.plot', { expression: 'ATT.Roll' })
  expect(logs.graphs.value.map(graph => graph.expression)).toEqual(['ATT.Roll'])
  await registry.invoke('log.show', { from: 1, to: 2 })
  expect(ctx.calls.at(-1)).toEqual({ name: 'log.graph', param: { expression: 'ATT.Roll', from: 1, to: 2 } })
  await registry.invoke('log.unplot', { expression: 'ATT.Roll' })
  expect(logs.graphs.value).toEqual([])
})

it('holds the erasing of the logs to confirm, and downloads none while armed', async () => {
  const ctx = testContext()
  const { registry, asked } = testRegistry(ctx)
  connectTo(ctx, heard(true))
  expect(registry.availability('logs.list')).toMatchObject({ reasonKey: 'logs.reason.armed' })
  connectTo(ctx, heard(false))
  await registry.invoke('logs.save', { id: 3 })
  expect(ctx.pushed).toMatchObject([{ id: 'refused-logs.reason.noSuch' }])
  await registry.invoke('logs.erase')
  expect(asked).toMatchObject([{ hold: true }])
})

it('saves the ticked logs in a folder, one after another, and stops at one that fails', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  connectTo(ctx, heard(false))
  const { logs } = ctx.tools
  logs.there.value = [1, 2, 3].map(id => ({ id, size: 1, time: id === 1 ? 1_700_000_000 : 0 }))
  expect(registry.availability('logs.saveTicked')).toMatchObject({ reasonKey: 'logs.reason.noneTicked' })
  logs.ticked.value = [1, 3]
  logs.download = log => Promise.resolve({ ok: true, data: new TextEncoder().encode(`data ${log.id}`) })
  await registry.invoke('logs.saveTicked')
  expect(ctx.saved).toEqual([
    { name: '2023-11-14T22-13-20 log-1.bin', text: 'data 1' }, { name: 'log-3.bin', text: 'data 3' },
  ])
  expect(logs.ticked.value).toEqual([])
  logs.ticked.value = [2, 3]
  logs.download = () => Promise.resolve({ ok: false, reasonKey: 'logs.reason.stopped' })
  await registry.invoke('logs.saveTicked')
  expect(ctx.saved).toHaveLength(2)
  expect(logs.ticked.value).toEqual([2, 3])
})

it('saves the parameters of a log, and puts a graph on an axis', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  const { logs } = ctx.tools
  logs.log.value = { ...LOG, params: [{ name: 'A', value: 1.5 }] }
  await registry.invoke('log.params')
  expect(ctx.saved).toEqual([{ name: 'a.param', text: 'A,1.5\n' }])
  await registry.invoke('log.plot', { expression: 'ATT.Roll' })
  await registry.invoke('log.axis', { expression: 'ATT.Roll', axis: 'right' })
  expect([...logs.axes.value]).toEqual([['ATT.Roll', 'right']])
  await registry.invoke('log.axis', { expression: 'ATT.Roll', axis: 'own' })
  expect(logs.axes.value.size).toBe(0)
})

it('converts, sorts and takes files out of logs', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  ctx.chosenMany.push(new File(['x'], 'a.bin'))
  Object.assign(ctx.tools.logs, {
    convert: () => Promise.resolve({ ok: true, data: new Uint8Array(0) }), folderOf: () => Promise.resolve('Copter/1'),
    inside: () => Promise.resolve([{ name: 'b.txt', data: new Uint8Array(0) }]),
  })
  await registry.invoke('log.convert', { to: 'gpx' })
  await registry.invoke('log.sort')
  ctx.chosenBytes.value = { name: 'c.bin', data: new Uint8Array(1) }
  await registry.invoke('log.inside')
  expect(ctx.saved.map(one => one.name)).toEqual(['a.gpx', 'Copter/1/a.bin', 'b.txt'])
})
