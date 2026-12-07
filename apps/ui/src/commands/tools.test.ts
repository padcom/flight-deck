// The commands of Setup's smaller tools.
import { expect, it } from 'vitest'
import { connectTo, heard, testContext, testRegistry } from './testing'

it('sends RTK corrections from the source that was typed', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  const { form, state } = ctx.tools.rtk
  expect(await registry.invoke('rtk.start')).toMatchObject({ status: 'disabled' })
  form.value = { ...form.value, kind: 'ntrip', host: ' caster ' }
  expect(await registry.invoke('rtk.start')).toMatchObject({ status: 'disabled' })
  form.value = { ...form.value, mount: 'BASE' }
  await registry.invoke('rtk.start')
  form.value = { ...form.value, kind: 'tcp' }
  await registry.invoke('rtk.start')
  expect(ctx.calls.map(c => c.param)).toEqual([
    { kind: 'ntrip', host: 'caster', port: 2101, mount: 'BASE', user: '', password: '', sendPosition: false },
    { kind: 'tcp', host: 'caster', port: 2101 },
  ])
  state.value = { ...state.value, phase: 'on' }
  expect(await registry.invoke('rtk.start')).toMatchObject({ status: 'disabled' })
})

it('asks, held, before the compass/motor calibration arms the motors, and stops it at once', async () => {
  const ctx = testContext()
  const { registry, asked } = testRegistry(ctx)
  connectTo(ctx, heard(true))
  expect(await registry.invoke('cal.compassmot.start')).toMatchObject({ status: 'disabled' })
  connectTo(ctx, heard(false))
  expect(await registry.invoke('cal.compassmot.stop')).toMatchObject({ status: 'disabled' })
  await registry.invoke('cal.compassmot.start')
  expect(asked).toMatchObject([{ hold: true }])
  ctx.tools.mot.state.value = { phase: 'running', samples: [], compensation: null }
  connectTo(ctx, heard(true))
  await registry.invoke('cal.compassmot.stop')
  expect(ctx.calls.map(c => c.name)).toEqual(['cal.compassmot.start', 'cal.compassmot.stop'])
  expect(asked).toHaveLength(1)
})

it('opens a terminal and sends lines to it', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  const { port, state } = ctx.tools.terminal
  expect(await registry.invoke('terminal.open')).toMatchObject({ status: 'disabled' })
  port.value = { path: 'A', baud: 9600 }
  await registry.invoke('terminal.open')
  state.value = { path: 'A' }
  await registry.invoke('terminal.send', { line: 'help' })
  expect(ctx.calls).toEqual([
    { name: 'terminal.open', param: { path: 'A', baud: 9600 } }, { name: 'terminal.write', param: { text: 'help\r\n' } },
  ])
})

it('sets up a Bluetooth module and says so', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  ctx.tools.bluetooth.setup.value = { path: 'A', name: 'X', pin: '1234', moduleBaud: 9600 }
  await registry.invoke('bluetooth.setup')
  expect(ctx.pushed).toMatchObject([{ severity: 'success' }])
})

it('saves where the RTK base is, uses it again, and forgets it', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  const { form, state, bases, baseName } = ctx.tools.rtk
  baseName.value = 'Field'
  expect(await registry.invoke('rtk.baseSave')).toMatchObject({ status: 'disabled' })
  state.value = { ...state.value, base: { lat: 52, lon: 21, alt: 130 } }
  await registry.invoke('rtk.baseSave')
  expect(bases.value).toEqual([{ name: 'Field', lat: 52, lon: 21, alt: 130 }])
  await registry.invoke('rtk.baseUse', { index: 0 })
  form.value = { ...form.value, serial: { path: 'A', baud: 9600 } }
  await registry.invoke('rtk.start')
  expect(ctx.calls.at(-1)!.param).toEqual({
    kind: 'serial', path: 'A', baud: 9600, base: { kind: 'fixed', lat: 52, lon: 21, alt: 130 },
    receiver: 'ublox', setSpeed: false, messages: { systems: ['gps', 'glonass', 'galileo', 'beidou'], short: false },
  })
  await registry.invoke('rtk.baseRemove', { index: 0 })
  expect(bases.value).toEqual([])
})
