// The parameters' commands.
import { expect, it } from 'vitest'
import { connectTo, heard, testContext, testRegistry } from './testing'

it('downloads the parameters once a vehicle is heard from, not while they are coming', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  await expect(registry.invoke('params.download')).resolves.toEqual({ status: 'disabled', reasonKey: 'vehicle.notConnected' })
  connectTo(ctx, heard(false))
  await expect(registry.invoke('params.download')).resolves.toMatchObject({ status: 'done', value: { kind: 'ready' } })
  ctx.params.state.value = { kind: 'downloading', received: 1, total: 2, method: null }
  await expect(registry.invoke('params.download')).resolves.toEqual({ status: 'disabled', reasonKey: 'setup.reason.downloading' })
  expect(ctx.calls).toEqual([{ name: 'download' }])
})

it('writes the drafts, and says there are none to write', async () => {
  const ctx = testContext()
  connectTo(ctx, heard(false))
  const { registry } = testRegistry(ctx)
  await expect(registry.invoke('params.write')).resolves.toEqual({ status: 'disabled', reasonKey: 'setup.reason.noDrafts' })
  ctx.drafts.push('FENCE_RADIUS')
  await expect(registry.invoke('params.write')).resolves.toMatchObject({ status: 'done' })
  expect(ctx.calls).toEqual([{ name: 'writeAll' }])
})
