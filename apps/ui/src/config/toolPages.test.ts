// The tools' pages in the app, over an in-memory backend.
import { flushPromises } from '@vue/test-utils'
import { expect, it } from 'vitest'
import { setup } from '../testing/workspace'

/**
 * The app on a Setup page.
 *
 * @param page the page
 * @returns the app
 */
async function on(page: string) {
  const app = setup()
  await flushPromises()
  await app.wrapper.find('[data-command-button="nav.setup"]').trigger('click')
  await flushPromises()
  await app.wrapper.find(`[data-nav-item="setup.${page}"]`).trigger('click')
  await flushPromises()

  return app
}

it('shows the RTK corrections that come', async () => {
  const { wrapper, server } = await on('rtk-gps-inject')
  await wrapper.find('[data-testid="rtk-kind"]').setValue('ntrip')
  expect(wrapper.find('[data-rtk="password"]').attributes('type')).toBe('password')
  server.emit('rtk.state', { phase: 'on', bytes: 250, dropped: 0, messages: { 1005: 2 } })
  await flushPromises()
  expect(wrapper.find('[data-testid="rtk-counts"]').text()).toContain('1005 × 2')
  expect(wrapper.find('[data-page]').text()).toContain('No vehicle is connected')
})

it('stops the compass/motor calibration when its page is left', async () => {
  const { wrapper, server, asked } = await on('compass-motor-calib')
  server.emit('cal.compassmot', {
    phase: 'running', samples: [{ throttle: 50, current: 9, interference: 45 }], compensation: [1, 2, 3],
  })
  await flushPromises()
  expect(wrapper.find('[data-testid="compassmot-verdict"]').text()).toContain('45 %')
  await wrapper.find('[data-command-button="nav.flight"]').trigger('click')
  await flushPromises()
  expect(asked).toContainEqual({ method: 'cal.compassmot.stop' })
})

it('shows what the device at the terminal says', async () => {
  const { wrapper, server, asked } = await on('terminal')
  server.emit('terminal.state', { path: 'A' })
  server.emit('terminal.data', { text: 'hello' })
  await flushPromises()
  expect(wrapper.find('[data-testid="terminal-text"]').text()).toBe('hello')
  await wrapper.find('[data-testid="terminal-line"]').setValue('help')
  await wrapper.find('[data-page] form').trigger('submit')
  await flushPromises()
  expect(asked).toContainEqual({ method: 'terminal.write' })
})

it('shows the Bluetooth setup', async () => {
  const { wrapper } = await on('bluetooth-setup')
  expect(wrapper.find('[data-page] [data-command-button="bluetooth.setup"]').exists()).toBe(true)
})
