// The download of the parameter definitions.
import { expect, it } from 'vitest'
import { definitionChoices } from './definitions'
import { testContext, testRegistry } from './testing'

it('downloads the definitions of a version or the latest, and has the vehicle\'s read again', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  await registry.invoke('definitions.download', { vehicle: 'plane', plane: '4.6.3' })
  await registry.invoke('definitions.download', { vehicle: 'blimp' })
  expect(ctx.calls).toEqual([
    { name: 'definitions.download', param: { vehicle: 'plane', version: '4.6.3' } },
    { name: 'describe' },
    { name: 'definitions.download', param: { vehicle: 'blimp', version: null } },
    { name: 'describe' },
  ])
  expect(ctx.pushed.map(({ text }) => text).slice(0, 2)).toEqual(['definitions.loading', 'definitions.done'])
  expect(await registry.invoke('definitions.download', { vehicle: 'plane', plane: '4.6' })).toMatchObject({ status: 'invalid' })
})

it('says why they were not downloaded', async () => {
  const ctx = testContext()
  ctx.outcome.value = { ok: false, reasonKey: 'definitions.reason.unreachable' }
  await testRegistry(ctx).registry.invoke('definitions.download', { vehicle: 'copter' })
  expect(ctx.pushed.at(-1)).toMatchObject({ severity: 'error', text: 'definitions.reason.unreachable' })
  expect(ctx.calls.map(({ name }) => name)).not.toContain('describe')
})

it('offers the versions the server has, and the latest without it', async () => {
  const ctx = testContext()
  ctx.tools.definitions.versions = () => Promise.resolve({ copter: ['4.6.3'] })
  const latest = { value: 'latest', label: 'definitions.latest' }
  expect(await definitionChoices(ctx)).toMatchObject({ copter: [latest, { value: '4.6.3', label: '4.6.3' }], plane: [latest] })
  ctx.tools.definitions.versions = () => Promise.reject(new Error('gone'))
  expect(await definitionChoices(ctx)).toMatchObject({ copter: [latest] })
})
