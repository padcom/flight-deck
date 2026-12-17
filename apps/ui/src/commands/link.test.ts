// The link's commands: connect to the simulator, connect to a target given (a pair), disconnect.
import { expect, it } from 'vitest'
import { currentOf } from '.'
import { connectChoices, targetOf } from './link'
import { connectTo, heard, testContext, testRegistry } from './testing'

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

it('says what came instead of a vehicle: nothing, text, bytes at the wrong baud rate, or MAVLink from no vehicle', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  const serial = { kind: 'serial', path: '/dev/cu.usbmodem1101', baud: 115_200 } as const
  const fail = (kind: 'nothing' | 'text' | 'noise' | 'mavlink', target: typeof serial | { kind: 'udp', port: number }) => {
    const came = { kind, bytes: 85, lines: ['Init', 'Free RAM'] }
    ctx.linkAfter.value = { kind: 'failed', target, error: 'No vehicle was heard', heard: came }

    return registry.invoke('link.connect', target)
  }
  await fail('text', serial)
  await fail('noise', serial)
  await fail('noise', { kind: 'udp', port: 14_550 })
  await fail('nothing', { kind: 'udp', port: 14_550 })
  expect(ctx.pushed.map(toast => toast.text)).toEqual([
    'flight.toast.heard.text {"target":"/dev/cu.usbmodem1101 @ 115200","bytes":85,"lines":"Init / Free RAM"}',
    'flight.toast.heard.noiseSerial {"target":"/dev/cu.usbmodem1101 @ 115200","bytes":85,"lines":"Init / Free RAM"}',
    'flight.toast.heard.noise {"target":"UDP :14550","bytes":85,"lines":"Init / Free RAM"}',
    'flight.toast.heard.nothing {"target":"UDP :14550","bytes":85,"lines":"Init / Free RAM"}',
  ])
})

it('makes the target from the arguments', () => {
  expect(targetOf({ kind: 'sim', port: 5 })).toEqual({ kind: 'sim' })
  expect([1, 4].map(vehicles => targetOf({ kind: 'sim', vehicles }))).toEqual([{ kind: 'sim' }, { kind: 'sim', vehicles: 4 }])
  expect(targetOf({ kind: 'udp', port: 14_550 })).toEqual({ kind: 'udp', port: 14_550 })
  expect(targetOf({ kind: 'udp', port: 14_550, host: ' 10.0.0.2 ' })).toEqual({ kind: 'udp', port: 14_550, host: '10.0.0.2' })
  expect(targetOf({ kind: 'tcp', host: 'sitl', port: 5760 })).toEqual({ kind: 'tcp', host: 'sitl', port: 5760 })
  expect(targetOf({ kind: 'tcp', port: 5760 })).toBeNull()
  expect(targetOf({ kind: 'udp', host: 'x' })).toBeNull()
})

it('makes UDP out and serial targets from the arguments', () => {
  expect(targetOf({ kind: 'udpout', host: '192.168.4.1', port: 14_550 }))
    .toEqual({ kind: 'udpout', host: '192.168.4.1', port: 14_550 })
  expect(targetOf({ kind: 'udpout', port: 14_550 })).toBeNull()
  expect(targetOf({ kind: 'serial', path: ' /dev/cu.usbmodem1101 ', baud: 115_200, host: '0.0.0.0', port: 14_550 }))
    .toEqual({ kind: 'serial', path: '/dev/cu.usbmodem1101', baud: 115_200 })
  expect(targetOf({ kind: 'serial', path: '/dev/ttyUSB0' })).toBeNull()
  expect(targetOf({ kind: 'serial', baud: 57_600 })).toBeNull()
})

it('keeps what a connection was made with, for the dialog to start from', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  await registry.invoke('link.connect', { kind: 'serial', path: 'COM3', baud: 57_600 })
  await registry.invoke('link.connect', { kind: 'tcp', host: 'sitl', port: 5760 })
  const kept = { kind: 'tcp', path: 'COM3', baud: 57_600, host: 'sitl', port: 5760 }
  expect(currentOf(registry.get('link.connect')!, ctx)).toEqual(kept)
  await registry.invoke('link.connect-sim')
  expect(ctx.preferences.connection.value).toEqual(kept)
})

it('connects to a serial port given', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  await registry.invoke('link.connect', { kind: 'serial', path: 'COM3', baud: 57_600 })
  expect(ctx.calls).toEqual([{ name: 'connect', param: { kind: 'serial', path: 'COM3', baud: 57_600 } }])
  await expect(registry.invoke('link.connect', { kind: 'serial', path: 'COM3' }))
    .resolves.toEqual({ status: 'disabled', reasonKey: 'flight.reason.targetIncomplete' })
})

it('offers the serial ports there are and the usual baud rates', async () => {
  const ctx = testContext()
  ctx.serialPorts.value = [{ path: '/dev/cu.usbmodem1101', manufacturer: 'ArduPilot' }, { path: '/dev/cu.usbserial-1' }]
  const choices = await connectChoices(ctx)
  expect(choices.path).toEqual([
    { value: '/dev/cu.usbmodem1101', label: '/dev/cu.usbmodem1101 (ArduPilot)' },
    { value: '/dev/cu.usbserial-1', label: '/dev/cu.usbserial-1' },
  ])
  expect(choices.baud?.map(choice => choice.value)).toEqual(expect.arrayContaining(['57600', '115200', '921600']))
})

it('offers no serial ports when the backend can\'t list them', async () => {
  const ctx = testContext()
  ctx.vehicle.ports = () => Promise.reject(new Error('no binding'))
  await expect(connectChoices(ctx)).resolves.toMatchObject({ path: [] })
})

it('lists the serial ports in a toast, or says there are none', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  await registry.invoke('link.ports')
  ctx.serialPorts.value = [{ path: 'COM3', manufacturer: 'Holybro' }, { path: 'COM4' }]
  await expect(registry.invoke('link.ports')).resolves.toMatchObject({ status: 'done', value: ctx.serialPorts.value })
  expect(ctx.pushed).toEqual([
    { id: 'link-ports', severity: 'info', text: 'flight.toast.noPorts' },
    { id: 'link-ports', severity: 'info', text: 'flight.toast.ports {"ports":"COM3 (Holybro), COM4"}' },
  ])
})

it('connects to a target given, and refuses one that is incomplete', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  await registry.invoke('link.connect', { kind: 'tcp', host: 'sitl', port: 5760 })
  expect(ctx.calls).toEqual([{ name: 'connect', param: { kind: 'tcp', host: 'sitl', port: 5760 } }])
  await expect(registry.invoke('link.connect', { kind: 'tcp', port: 5760 }))
    .resolves.toEqual({ status: 'disabled', reasonKey: 'flight.reason.targetIncomplete' })
  await expect(registry.invoke('link.connect', { kind: 'pigeon' })).resolves.toMatchObject({ status: 'invalid' })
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

it('finds a vehicle and connects to it, or says there is none', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  await registry.invoke('link.find')
  expect(ctx.pushed.at(-1)).toMatchObject({ severity: 'error', text: 'flight.toast.notFound' })
  ctx.vehicle.find = () => Promise.resolve({ kind: 'serial', path: '/dev/a', baud: 57_600 })
  await registry.invoke('link.find')
  expect(ctx.calls.at(-1)).toEqual({ name: 'connect', param: { kind: 'serial', path: '/dev/a', baud: 57_600 } })
})

it('asks before the link to an armed vehicle is dropped', async () => {
  const ctx = testContext()
  const { registry, asked } = testRegistry(ctx, false)
  connectTo(ctx, heard(true))
  await registry.invoke('link.disconnect')
  expect([asked.length, ctx.calls.length]).toEqual([1, 0])
  connectTo(ctx, heard(false))
  await registry.invoke('link.disconnect')
  expect([asked.length, ctx.calls.length]).toEqual([1, 1])
})

it('has the telemetry sent again, over a connection that ended too', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  await expect(registry.invoke('link.telemetry')).resolves.toEqual({ status: 'disabled', reasonKey: 'flight.reason.notLinked' })
  connectTo(ctx, heard(false))
  await registry.invoke('link.telemetry')
  expect(ctx.calls.map(({ name }) => name)).toEqual(['askAgain'])
  const target = { kind: 'serial', path: 'COM3', baud: 57_600 } as const
  ctx.vehicle.link.value = { kind: 'failed', target, error: 'gone', ended: true }
  await registry.invoke('link.telemetry')
  expect(ctx.calls.at(-1)).toEqual({ name: 'connect', param: target })
})
