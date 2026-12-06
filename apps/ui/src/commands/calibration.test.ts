// The calibrations' commands: none starts without a vehicle, while armed, or while another runs; each step is enabled when the
// calibration is at it; the reboot and the ESC calibration are held to confirm; a one-step calibration says how it went.
import { expect, it } from 'vitest'
import { connectTo, heard, testContext, testRegistry } from './testing'

it('registers a command for every step of every calibration', () => {
  const ids = testRegistry(testContext()).registry.list().map(c => c.id).filter(id => id.startsWith('cal.'))
  expect(ids.toSorted()).toEqual([
    'cal.accel.cancel',
    'cal.accel.level',
    'cal.accel.next',
    'cal.accel.simple',
    'cal.accel.start',
    'cal.compass.accept',
    'cal.compass.cancel',
    'cal.compass.start',
    'cal.esc.start',
    'cal.radio.cancel',
    'cal.radio.next',
    'cal.radio.save',
    'cal.radio.start',
  ])
})

it('starts the accelerometer calibration only on a connected, disarmed vehicle with no calibration running', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  await expect(registry.invoke('cal.accel.start')).resolves.toEqual({ status: 'disabled', reasonKey: 'vehicle.notConnected' })
  connectTo(ctx, heard(true))
  await expect(registry.invoke('cal.accel.start')).resolves.toEqual({ status: 'disabled', reasonKey: 'cal.reason.armed' })
  connectTo(ctx, heard(false))
  ctx.calibration.compass.value = { phase: 'running', compasses: [] }
  await expect(registry.invoke('cal.accel.level')).resolves.toEqual({ status: 'disabled', reasonKey: 'cal.reason.busy' })
  ctx.calibration.compass.value = { phase: 'idle', compasses: [] }
  await expect(registry.invoke('cal.accel.start')).resolves.toEqual({ status: 'done', value: { ok: true } })
  expect(ctx.calls).toEqual([{ name: 'startAccel' }])
})

it('says Done, next only when the vehicle asks for a position, and stops a calibration that runs', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  connectTo(ctx, heard(false))
  await expect(registry.invoke('cal.accel.next')).resolves.toEqual({ status: 'disabled', reasonKey: 'cal.reason.notAsked' })
  await expect(registry.invoke('cal.accel.cancel')).resolves.toEqual({ status: 'disabled', reasonKey: 'cal.reason.notRunning' })
  ctx.calibration.accel.value = { phase: 'place', position: 2, done: [1] }
  await registry.invoke('cal.accel.next')
  await registry.invoke('cal.accel.cancel')
  expect(ctx.calls).toEqual([{ name: 'nextAccel' }, { name: 'cancelAccel' }])
})

it('says how the level calibration went, and why the vehicle refused the simple one', async () => {
  const ctx = testContext()
  connectTo(ctx, heard(false))
  const { registry } = testRegistry(ctx)
  await registry.invoke('cal.accel.level')
  ctx.outcome.value = { ok: false, reasonKey: 'vehicle.refused', reasonParams: { result: 'FAILED' } }
  await registry.invoke('cal.accel.simple')
  expect(ctx.pushed).toEqual([
    { id: 'cal.levelDone', severity: 'success', text: 'cal.levelDone' },
    { id: 'refused-vehicle.refused', severity: 'error', text: 'vehicle.refused {"result":"FAILED"}' },
  ])
})

it('accepts a compass calibration once a compass reported success, and cancels one that runs', async () => {
  const ctx = testContext()
  connectTo(ctx, heard(false))
  const { registry } = testRegistry(ctx)
  await expect(registry.invoke('cal.compass.accept')).resolves.toMatchObject({ reasonKey: 'cal.reason.notReported' })
  const report = {
    ok: true, status: 'SUCCESS', fitness: 5, offsets: [1, 2, 3], diagonals: [1, 1, 1], offDiagonals: [0, 0, 0], scaleFactor: 1,
    oldOrientation: 0, newOrientation: 0, autosaved: false,
  }
  ctx.calibration.compass.value = { phase: 'reported', compasses: [{ id: 0, status: 'SUCCESS', pct: 100, report }] }
  await registry.invoke('cal.compass.accept')
  await registry.invoke('cal.compass.cancel')
  expect(ctx.calls).toEqual([{ name: 'acceptCompass' }, { name: 'cancelCompass' }])
  expect(ctx.pushed[0]).toMatchObject({ id: 'cal.accepted', severity: 'success' })
})

it('reboots the vehicle only after a held confirmation', async () => {
  const ctx = testContext()
  connectTo(ctx, heard(false))
  await expect(testRegistry(ctx, false).registry.invoke('vehicle.reboot')).resolves.toEqual({ status: 'cancelled' })
  const { registry, asked } = testRegistry(ctx)
  await registry.invoke('vehicle.reboot')
  expect(asked.at(-1)).toEqual({ titleKey: 'cmd.vehicle.rebootTitle', bodyKey: 'cmd.vehicle.rebootBody', hold: true })
  expect(ctx.calls).toEqual([{ name: 'reboot' }])
})

it('steps through the radio calibration, which needs RC channels, and writes what it found', async () => {
  const ctx = testContext()
  connectTo(ctx, heard(false))
  const { registry } = testRegistry(ctx)
  await expect(registry.invoke('cal.radio.start')).resolves.toEqual({ status: 'disabled', reasonKey: 'cal.reason.noRc' })
  connectTo(ctx, { ...heard(false), rc: { channels: [1500, 1500], rssi: 100, at: 0 } })
  await registry.invoke('cal.radio.start')
  await expect(registry.invoke('cal.radio.save')).resolves.toMatchObject({ reasonKey: 'cal.reason.notReviewed' })
  await registry.invoke('cal.radio.next')
  ctx.calibration.radio.value = { phase: 'review', min: [1100], max: [1900], trim: [1500] }
  await registry.invoke('cal.radio.save')
  // The test store has no parameters: nothing is drafted, and the calibration ends saved.
  expect(ctx.calls.map(c => c.name)).toEqual(['startRadio', 'nextRadio', 'endRadio'])
  expect(ctx.calibration.radio.value.phase).toBe('saved')
})

it('asks for the ESC calibration only for a vehicle that has ESC_CALIBRATION, after a held confirmation', async () => {
  const ctx = testContext()
  connectTo(ctx, heard(false))
  const { registry, asked } = testRegistry(ctx)
  await expect(registry.invoke('cal.esc.start')).resolves.toMatchObject({ reasonKey: 'cal.reason.noEscCalibration' })
  Object.assign(ctx.params, { has: (name: string) => name === 'ESC_CALIBRATION' })
  Object.assign(ctx.params, { write: () => Promise.resolve({ ok: true, value: 3 }) })
  await registry.invoke('cal.esc.start')
  expect(asked.at(-1)).toEqual({ titleKey: 'cmd.cal.esc.startTitle', bodyKey: 'cmd.cal.esc.startBody', hold: true })
  expect(ctx.calls).toEqual([{ name: 'draft' }])
  expect(ctx.pushed[0]).toMatchObject({ id: 'cal.escSet', severity: 'success' })
})
