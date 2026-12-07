// The vehicle's commands: arm and disarm (held to confirm), the modes, takeoff; a refusal is said in a toast.
import { expect, it } from 'vitest'
import { connectTo, heard, testContext, testRegistry } from './testing'

it('arms a connected, disarmed vehicle after a held confirmation', async () => {
  const ctx = testContext()
  const { registry, asked } = testRegistry(ctx)
  await expect(registry.invoke('vehicle.arm')).resolves.toEqual({ status: 'disabled', reasonKey: 'vehicle.notConnected' })
  connectTo(ctx, heard(false))
  await expect(registry.invoke('vehicle.arm')).resolves.toEqual({ status: 'done', value: { ok: true } })
  expect(asked).toEqual([{ titleKey: 'cmd.vehicle.armTitle', bodyKey: 'cmd.vehicle.armBody', hold: true }])
  expect(ctx.calls).toEqual([{ name: 'arm' }])
})

it('does not arm when the confirmation is declined, nor an armed vehicle', async () => {
  const ctx = testContext()
  connectTo(ctx, heard(false))
  await expect(testRegistry(ctx, false).registry.invoke('vehicle.arm')).resolves.toEqual({ status: 'cancelled' })
  connectTo(ctx, heard(true))
  await expect(testRegistry(ctx).registry.invoke('vehicle.arm'))
    .resolves.toEqual({ status: 'disabled', reasonKey: 'flight.reason.armed' })
  expect(ctx.calls).toEqual([])
})

it('disarms only an armed vehicle, after a held confirmation', async () => {
  const ctx = testContext()
  connectTo(ctx, heard(false))
  const { registry, asked } = testRegistry(ctx)
  await expect(registry.invoke('vehicle.disarm')).resolves.toEqual({ status: 'disabled', reasonKey: 'flight.reason.disarmed' })
  connectTo(ctx, heard(true))
  await registry.invoke('vehicle.disarm')
  expect(asked[0]).toMatchObject({ titleKey: 'cmd.vehicle.disarmTitle', hold: true })
  expect(ctx.calls).toEqual([{ name: 'disarm' }])
})

it('says why the vehicle refused, in a toast', async () => {
  const ctx = testContext()
  connectTo(ctx, heard(false))
  ctx.outcome.value = { ok: false, reasonKey: 'vehicle.refused', reasonParams: { result: 'DENIED' } }
  await testRegistry(ctx).registry.invoke('vehicle.arm')
  expect(ctx.pushed).toEqual([{ id: 'refused-vehicle.refused', severity: 'error', text: 'vehicle.refused {"result":"DENIED"}' }])
})

it('lists one entry per mode, the common Copter ones first, and sets the mode by its number', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  const entries = registry.get('vehicle.mode')!.entries!(ctx)
  expect(entries.map(e => e.args.mode)).toEqual(expect.arrayContaining([0, 2, 5, 4, 3, 6, 9, 7, 16]))
  expect(entries[2]?.label).toBe('cmd.vehicle.modeOf {"mode":"cmd.mode.loiter"}')
  connectTo(ctx, heard(false))
  await registry.invoke('vehicle.mode', { mode: 5 })
  expect(ctx.calls).toEqual([{ name: 'setMode', param: 5 }])
  await expect(registry.invoke('vehicle.mode', { mode: 8 })).resolves.toMatchObject({ reasonKey: 'flight.reason.noMode' })
})

it('takes off only armed, put in GUIDED first, to an altitude from 1 to 120 m', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  connectTo(ctx, heard(false, 4))
  await expect(registry.invoke('vehicle.takeoff', { altitude: 20 }))
    .resolves.toEqual({ status: 'disabled', reasonKey: 'flight.reason.disarmed' })
  connectTo(ctx, heard(true, 5))
  await expect(registry.invoke('vehicle.takeoff', { altitude: 200 })).resolves.toMatchObject({ status: 'invalid' })
  await registry.invoke('vehicle.takeoff', { altitude: 20 })
  expect(ctx.calls).toEqual([{ name: 'setMode', param: 4 }, { name: 'takeoff', param: 20 }])
  expect(registry.get('vehicle.takeoff.ask')?.listed).toBe(true)
})

it('selects a vehicle heard on the link, one palette entry per vehicle, and no other', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  await expect(registry.invoke('vehicle.select', { system: 2 }))
    .resolves.toEqual({ status: 'disabled', reasonKey: 'vehicle.notConnected' })
  connectTo(ctx, heard(false))
  ctx.vehicle.vehicles.value = [{ system: 1, type: 2, lost: false }, { system: 2, type: 2, lost: true }]
  expect(registry.get('vehicle.select')!.entries!(ctx).map(e => `${e.label} ${JSON.stringify(e.args)}`))
    .toEqual(['cmd.vehicle.selectOf {"system":1} {"system":1}', 'cmd.vehicle.selectOf {"system":2} {"system":2}'])
  await expect(registry.invoke('vehicle.select', { system: 2 })).resolves.toEqual({ status: 'done', value: { ok: true } })
  await expect(registry.invoke('vehicle.select', { system: 3 }))
    .resolves.toEqual({ status: 'disabled', reasonKey: 'flight.reason.unknownVehicle', reasonParams: { system: 3 } })
  expect(ctx.calls).toEqual([{ name: 'select', param: 2 }])
})

it('asks before the mode is changed in a failsafe', async () => {
  const ctx = testContext()
  const { registry, asked } = testRegistry(ctx)
  const state = heard(true)
  connectTo(ctx, { ...state, heartbeat: { ...state.heartbeat!, systemStatus: 5 } })
  await registry.invoke('vehicle.mode', { mode: 5 })
  expect(asked).toHaveLength(1)
})
