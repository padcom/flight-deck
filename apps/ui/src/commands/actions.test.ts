// The commands that have the vehicle do something.
import { expect, it } from 'vitest'
import { auxChoices, pressedPlace } from './actions'
import { connectTo, heard, testContext, testRegistry } from './testing'

/**
 * The commands over a connected vehicle.
 *
 * @param armed whether it is armed
 * @param mode its mode
 * @returns the context and the registry
 */
function connected(armed: boolean, mode = 5) {
  const ctx = testContext()
  connectTo(ctx, heard(armed, mode))

  return { ctx, ...testRegistry(ctx) }
}

it('flies to a place only armed, put in GUIDED first', async () => {
  const place = { lat: 52, lon: 21, alt: 20 }
  expect(connected(false, 4).registry.availability('vehicle.goto', place)).toMatchObject({ reasonKey: 'flight.reason.disarmed' })
  const loitering = connected(true, 5)
  await loitering.registry.invoke('vehicle.goto', place)
  expect(loitering.ctx.calls.map(call => call.name)).toEqual(['setMode', 'act'])
  const { ctx, registry } = connected(true, 4)
  await registry.invoke('vehicle.goto', place)
  expect(ctx.calls).toEqual([{ name: 'act', param: { do: 'goto', ...place } }])
  expect(registry.availability('vehicle.altitude', { alt: 5 })).toMatchObject({ reasonKey: 'flight.reason.noPosition' })
})

it('changes altitude where the vehicle is, when that is fresh', async () => {
  const { ctx, registry } = connected(true, 4)
  const position = { lat: 1, lon: 2, altMsl: 0, altRel: 0, vn: 0, ve: 0, vd: 0, heading: 0, at: Date.now() }
  connectTo(ctx, { ...heard(true, 4), position })
  await registry.invoke('vehicle.altitude', { alt: 30 })
  expect(ctx.calls[0]!.param).toMatchObject({ do: 'goto', lat: 1, lon: 2, alt: 30 })
  connectTo(ctx, { ...heard(true, 4), position: { ...position, at: Date.now() - 5000 } })
  expect(registry.availability('vehicle.altitude', { alt: 5 })).toMatchObject({ enabled: false })
})

it('does not stop a vehicle that flies somewhere in GUIDED for another altitude', async () => {
  const { ctx, registry } = connected(true, 4)
  const position = { lat: 1, lon: 2, altMsl: 0, altRel: 0, vn: 0, ve: 0, vd: 0, heading: 0, at: Date.now() }
  const values = { targetLat: 5, targetLon: 6 }
  connectTo(ctx, { ...heard(true, 4), position, values })
  await registry.invoke('vehicle.altitude', { alt: 30 })
  connectTo(ctx, { ...heard(true, 6), position, values })
  await registry.invoke('vehicle.altitude', { alt: 30 })
  expect(ctx.calls.filter(call => call.name === 'act').map(call => call.param)).toMatchObject([
    { do: 'goto', lat: 5, lon: 6, alt: 30 }, { do: 'goto', lat: 1, lon: 2, alt: 30 },
  ])
})

it('offers the auxiliary functions by name', () => {
  const ctx = testContext()
  expect(auxChoices(ctx).function).toEqual([])
  ctx.params.meta = () => ({ values: { 0: 'Do Nothing', 9: 'Camera Trigger' } })
  expect(auxChoices(ctx).function).toEqual([{ value: '9', label: 'Camera Trigger (9)' }])
})

it('holds the emergency stop to confirm, and calibrates no sensor of an armed vehicle', async () => {
  const { ctx, registry, asked } = connected(true)
  await registry.invoke('vehicle.emergencyStop')
  expect(asked).toMatchObject([{ hold: true }])
  expect(ctx.calls).toEqual([{ name: 'act', param: { do: 'emergencyStop' } }])
  expect(registry.availability('vehicle.calibrateGyro')).toMatchObject({ enabled: false })
})

it('starts the place asked for where the map was pressed', () => {
  const ctx = testContext()
  expect(pressedPlace(ctx)).toEqual({})
  ctx.pressed.value = { lat: 52.123456789, lon: 21 }
  expect(pressedPlace(ctx)).toEqual({ lat: 52.1234568, lon: 21 })
})

it('moves an output to and fro, and stops when the vehicle refuses', async () => {
  const { ctx, registry } = connected(false)
  await registry.invoke('vehicle.servoRepeat', { channel: 9, low: 1000, high: 2000 })
  expect(ctx.calls.map(({ param }) => (param as { pulse?: number }).pulse)).toEqual([1000, 2000, 1000])
  ctx.calls.length = 0
  ctx.outcome.value = { ok: false, reasonKey: 'vehicle.refused' }
  await registry.invoke('vehicle.relayRepeat', { relay: 1 })
  expect(ctx.calls).toHaveLength(1)
})
