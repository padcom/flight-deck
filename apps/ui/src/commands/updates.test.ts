// The app's updates.
import { expect, it } from 'vitest'
import { connectTo, heard, testContext, testRegistry } from './testing'

it('fetches an update that is found, and installs it unless the vehicle is armed', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  const can = () => ['check', 'fetch', 'install'].filter(what => registry.availability(`updates.${what}`)?.enabled)
  expect(can()).toEqual(['check'])
  ctx.updates.state.value = { kind: 'available', version: '2.0.0' }
  expect(can()).toEqual(['check', 'fetch'])
  await registry.invoke('updates.fetch')
  ctx.updates.state.value = { kind: 'ready', version: '2.0.0' }
  connectTo(ctx, heard(true))
  expect(can()).toEqual([])
  connectTo(ctx, heard(false))
  await registry.invoke('updates.install')
  expect(ctx.calls.filter(({ name }) => name === 'update').map(({ param }) => param)).toEqual(['fetch', 'install'])
})
