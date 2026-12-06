// The link's commands: connect to the simulator, connect to a target given (a pair), disconnect.
import { expect, it } from 'vitest'
import { targetOf } from './link'
import { testContext, testRegistry } from './testing'

it('connects to the simulator', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  await expect(registry.invoke('link.connect-sim')).resolves.toMatchObject({ status: 'done', value: { kind: 'connected' } })
  expect(ctx.calls).toEqual([{ name: 'connect', param: { kind: 'sim' } }])
})

it('does not connect while a connection is being made', async () => {
  const ctx = testContext()
  ctx.vehicle.link.value = { kind: 'connecting', target: { kind: 'sim' } }
  const { registry } = testRegistry(ctx)
  await expect(registry.invoke('link.connect-sim'))
    .resolves.toEqual({ status: 'disabled', reasonKey: 'flight.reason.connecting' })
  expect(ctx.calls).toEqual([])
})

it('says why a connection failed', async () => {
  const ctx = testContext()
  ctx.linkAfter.value = { kind: 'failed', target: { kind: 'sim' }, error: 'no answer' }
  const { registry } = testRegistry(ctx)
  await registry.invoke('link.connect-sim')
  expect(ctx.pushed).toEqual([{ id: 'link-failed', severity: 'error', text: 'flight.toast.connectFailed {"error":"no answer"}' }])
})

it('makes the target from the arguments', () => {
  expect(targetOf({ kind: 'sim', port: 5 })).toEqual({ kind: 'sim' })
  expect(targetOf({ kind: 'udp', port: 14_550 })).toEqual({ kind: 'udp', port: 14_550 })
  expect(targetOf({ kind: 'udp', port: 14_550, host: ' 10.0.0.2 ' })).toEqual({ kind: 'udp', port: 14_550, host: '10.0.0.2' })
  expect(targetOf({ kind: 'tcp', host: 'sitl', port: 5760 })).toEqual({ kind: 'tcp', host: 'sitl', port: 5760 })
  expect(targetOf({ kind: 'tcp', port: 5760 })).toBeNull()
  expect(targetOf({ kind: 'udp', host: 'x' })).toBeNull()
})

it('connects to a target given, and refuses one that is incomplete', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  await registry.invoke('link.connect', { kind: 'tcp', host: 'sitl', port: 5760 })
  expect(ctx.calls).toEqual([{ name: 'connect', param: { kind: 'tcp', host: 'sitl', port: 5760 } }])
  await expect(registry.invoke('link.connect', { kind: 'tcp', port: 5760 }))
    .resolves.toEqual({ status: 'disabled', reasonKey: 'flight.reason.targetIncomplete' })
  await expect(registry.invoke('link.connect', { kind: 'serial' })).resolves.toMatchObject({ status: 'invalid' })
})

it('lists the asking connect command, not the real one', () => {
  const { registry } = testRegistry(testContext())
  expect(registry.get('link.connect')?.listed).toBe(false)
  expect(registry.get('link.connect.ask')?.listed).toBe(true)
  expect(registry.availability('link.connect.ask')).toEqual({ enabled: true })
})

it('disconnects only when there is a link', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  await expect(registry.invoke('link.disconnect')).resolves.toEqual({ status: 'disabled', reasonKey: 'flight.reason.notLinked' })
  ctx.vehicle.link.value = { kind: 'failed', target: { kind: 'sim' }, error: 'gone' }
  await registry.invoke('link.disconnect')
  expect(ctx.calls).toEqual([{ name: 'disconnect' }])
})
