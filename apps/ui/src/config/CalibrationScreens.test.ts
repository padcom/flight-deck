// The accelerometer and compass calibration pages in the app, over an in-memory backend: they show the calibration as the
// backend's events say it is, and their buttons are the commands that ask the backend.
import type { CompassCalReport } from '@flight-deck/contract'
import { flushPromises } from '@vue/test-utils'
import { expect, it } from 'vitest'
import { flying, setup } from '../testing/workspace'

/**
 * The app connected to a disarmed vehicle, on a Setup page.
 *
 * @param page the page
 * @returns the app, the backend and what it was asked
 */
async function onPage(page: string) {
  const app = setup()
  await flushPromises()
  app.server.emit('link.state', { kind: 'connected', target: { kind: 'sim' }, system: 1 })
  app.server.emit('vehicle.state', flying())
  await app.wrapper.find('[data-command-button="nav.setup"]').trigger('click')
  await flushPromises()
  await app.wrapper.find(`[data-nav-item="${page}"]`).trigger('click')
  await flushPromises()

  return app
}

it('lights the position the vehicle asks for, says Done, next, and shows how the calibration ended', async () => {
  const { wrapper, server, asked } = await onPage('setup.accel-calibration')
  const page = wrapper.find('[data-page="setup.accel-calibration"]')
  expect(page.find('[data-testid="accel-status"]').text()).toBe('Press Calibrate Accel to start.')
  await page.find('[data-command-button="cal.accel.start"]').trigger('click')
  server.emit('cal.accel', { phase: 'place', position: 2, done: [1] })
  await flushPromises()
  expect(page.findAll('[data-position]').map(p => p.attributes('data-state')))
    .toEqual(['done', 'current', 'waiting', 'waiting', 'waiting', 'waiting'])
  expect(page.find('[data-testid="accel-status"]').text())
    .toBe('Place the vehicle: On its left side. Hold it still, then press Done, next.')
  await page.find('[data-command-button="cal.accel.next"]').trigger('click')
  await flushPromises()
  expect(asked.map(a => a.method)).toEqual(['cal.accel.start', 'cal.accel.next'])
  server.emit('cal.accel', { phase: 'failed', position: null, done: [1, 2], reasonKey: 'cal.reason.silent' })
  await flushPromises()
  expect(page.find('[data-testid="accel-status"]').text())
    .toBe('Calibration failed: The vehicle stopped saying anything of the calibration.')
})

it('shows each compass\'s progress, then the reports to accept, then asks for the reboot', async () => {
  const { wrapper, server, asked } = await onPage('setup.compass-legacy')
  const page = wrapper.find('[data-page="setup.compass-legacy"]')
  server.emit('cal.compass', { phase: 'running', compasses: [{ id: 0, status: 'RUNNING_STEP_ONE', pct: 40, report: null }] })
  await flushPromises()
  expect(page.find('[data-testid="compass-pct"]').text()).toBe('40 %')
  expect(page.find('[data-command-button="cal.compass.accept"]').attributes('aria-disabled')).toBe('true')
  const report: CompassCalReport = {
    ok: true, status: 'SUCCESS', fitness: 8.25, offsets: [12, -3, 40], diagonals: [1, 1, 1], offDiagonals: [0, 0, 0],
    scaleFactor: 1, oldOrientation: 0, newOrientation: 0, autosaved: false,
  }
  server.emit('cal.compass', { phase: 'reported', compasses: [{ id: 0, status: 'SUCCESS', pct: 100, report }] })
  await flushPromises()
  expect(page.find('[data-report="1"]').text()).toContain('8.3')
  await page.find('[data-command-button="cal.compass.accept"]').trigger('click')
  await flushPromises()
  expect(asked.map(a => a.method)).toEqual(['cal.compass.accept'])
  server.emit('cal.compass', { phase: 'accepted', compasses: [{ id: 0, status: 'SUCCESS', pct: 100, report }] })
  await flushPromises()
  expect(page.find('[data-testid="compass-reboot"]').text()).toContain('Reboot the vehicle to use the new calibration.')
})
