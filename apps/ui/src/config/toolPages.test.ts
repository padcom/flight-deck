// The tools' pages in the app, over an in-memory backend.
import { flushPromises } from '@vue/test-utils'
import { expect, it } from 'vitest'
import { flying, setup } from '../testing/workspace'

/**
 * The app on a Setup page.
 *
 * @param page the page
 * @param overrides what the backend answers
 * @returns the app
 */
async function on(page: string, overrides: Parameters<typeof setup>[0] = {}) {
  const app = setup(overrides)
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

it('reads the WiFi bridge, its passwords hidden', async () => {
  const station = { mode: 0, stationSsid: '', stationPassword: '' }
  const settings = { ssid: 'Drone', password: 'ardupilot', channel: 6, baud: 921_600, ...station }
  const { wrapper, server } = await on('esp8266-setup', { 'esp.load': () => ({ ok: true, settings }) })
  server.emit('link.state', { kind: 'connected', target: { kind: 'sim' }, system: 1 })
  server.emit('vehicle.state', flying())
  await flushPromises()
  await wrapper.find('[data-page] [data-command-button="esp.load"]').trigger('click')
  await flushPromises()
  expect((wrapper.find('[data-esp="ssid"]').element as HTMLInputElement).value).toBe('Drone')
  expect(wrapper.find('[data-esp="password"]').attributes('type')).toBe('password')
})

it('says where the antenna tracker points', async () => {
  const { wrapper, server } = await on('antenna-tracker-ui')
  expect(wrapper.findAll('[data-axis]')).toHaveLength(2)
  server.emit('tracker.state', { on: true, pan: 91.2, tilt: 10 })
  await flushPromises()
  expect(wrapper.find('[data-testid="tracker-state"]').text()).toContain('91°')
})

it('shows the joystick\'s channels', async () => {
  const { wrapper } = await on('joystick')
  expect(wrapper.findAll('[data-channel]')).toHaveLength(8)
  expect(wrapper.find('[data-testid="joystick-pad"]').text()).toContain('No joystick')
})

it('says how the CubeID\'s update goes', async () => {
  const { wrapper, server } = await on('cubeid-update')
  server.emit('cubeid.state', { phase: 'failed', progress: 0, reasonKey: 'cubeid.reason.none' })
  await flushPromises()
  expect(wrapper.find('[data-testid="cubeid-state"]').text()).toContain('No CubeID was found')
})

it('lets the PX4Flow measure again when its page is left', async () => {
  const { wrapper, server, asked } = await on('px4flow')
  server.emit('flow.state', { on: true })
  await flushPromises()
  await wrapper.find('[data-command-button="nav.flight"]').trigger('click')
  await flushPromises()
  expect(asked).toContainEqual({ method: 'flow.stop' })
})

it('restarts the scripts only on a vehicle', async () => {
  const { wrapper } = await on('script-repl')
  expect(wrapper.find('[data-page] [data-command-button="scripting.restart"]').attributes('aria-disabled')).toBe('true')
})

it('reads a DroneCAN node\'s parameters, and follows the bus only while its page is shown', async () => {
  const { wrapper, server, asked } = await on('dronecan', {
    'can.params': () => ({ ok: true, params: [{ name: 'RATE', kind: 'int', value: 5 }] }),
  })
  const button = (id: string) => wrapper.find(`[data-page] [data-command-button="${id}"]`)
  server.emit('link.state', { kind: 'connected', target: { kind: 'sim' }, system: 1 })
  server.emit('vehicle.state', flying())
  server.emit('can.state', {
    bus: 1, nodes: [{ id: 42, name: 'org.example.gps', uptime: 9, health: 1, mode: 0, software: '1.4', hardware: '2.0' }],
  })
  await flushPromises()
  expect(wrapper.find('[data-node="42"]').text()).toContain('Warning')
  await wrapper.find('[data-node="42"] button').trigger('click')
  await button('can.read').trigger('click')
  await flushPromises()
  expect(wrapper.find('[data-can-param="RATE"]').exists()).toBe(true)
  expect(button('can.write').attributes('aria-disabled')).toBe('true')
  await wrapper.find('[data-command-button="nav.flight"]').trigger('click')
  await flushPromises()
  expect(asked).toContainEqual({ method: 'can.stop' })
})
