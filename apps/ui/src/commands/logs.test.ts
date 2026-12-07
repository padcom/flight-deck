// The commands of the logs.
import { expect, it } from 'vitest'
import { connectTo, heard, testContext, testRegistry } from './testing'

const LOG = {
  name: 'a.bin', seconds: 9, beginsAt: null, skipped: 0, tables: [], modes: [], notes: [], texts: [], params: [], track: [],
  findings: [],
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
