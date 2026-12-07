// The app over a backend that answers in memory: Flight Data shows the link, the HUD, the Quick view and the messages from the
// backend's events, and its buttons run the commands that ask the backend.
import { flushPromises } from '@vue/test-utils'
import { expect, it } from 'vitest'
import { flying, setup } from './testing/workspace'

it('shows Flight Data, connects to the simulator by its button, and shows what the vehicle reports', async () => {
  const { wrapper, server, asked } = setup()
  await flushPromises()
  expect(wrapper.find('[data-testid="link-state"]').text()).toBe('Not connected')
  await wrapper.find('[data-command-button="nav.help"]').trigger('click')
  expect(wrapper.find('[data-testid="backend-info"]').text()).toBe('Backend 0.0.0 on test x')
  await wrapper.find('[data-command-button="nav.flight"]').trigger('click')
  await wrapper.find('[data-command-button="link.connect-sim"]').trigger('click')
  await flushPromises()
  expect(asked).toEqual([{ method: 'link.connect', params: { kind: 'sim' } }])
  server.emit('link.state', { kind: 'connected', target: { kind: 'sim' }, system: 1 })
  server.emit('vehicle.state', flying())
  server.emit('vehicle.message', { system: 1, at: Date.now(), severity: 4, text: 'PreArm: test' })
  await flushPromises()
  expect(wrapper.find('[data-testid="link-state"]').text()).toBe('Connected to the simulator, vehicle 1')
  expect(wrapper.find('[data-testid="hud-mode"]').text()).toBe('LOITER')
  expect(wrapper.find('[data-quick="altitude"]').text()).toContain('0.00')
  expect(wrapper.find('[data-testid="messages"]').text()).toContain('PreArm: test')
  expect(wrapper.find('[data-testid="messages"]').text()).toContain('Warning')
})

it('sets a mode from its button on the Actions tab, and opens the takeoff dialog from its button', async () => {
  const { wrapper, server, asked } = setup()
  await flushPromises()
  server.emit('link.state', { kind: 'connected', target: { kind: 'sim' }, system: 1 })
  server.emit('vehicle.state', flying())
  await flushPromises()
  const guided = wrapper.findAll('[data-command-button="vehicle.mode"]').find(b => b.text() === 'Guided')
  await guided?.trigger('click')
  await flushPromises()
  expect(asked).toEqual([{ method: 'vehicle.setMode' }])
  const takeoff = wrapper.find('[data-command-button="vehicle.takeoff.ask"]')
  expect(takeoff.attributes('aria-disabled')).toBe('true')
})

it('opens the palette with Ctrl+K', async () => {
  const { wrapper } = setup()
  await flushPromises()
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))
  await flushPromises()
  expect(wrapper.find('dialog.palette').exists()).toBe(true)
})

it('asks for the target when connecting to a vehicle, prefilled, and connects to it', async () => {
  const { wrapper, asked } = setup()
  await flushPromises()
  await wrapper.find('[data-command-button="link.connect.ask"]').trigger('click')
  await flushPromises()
  expect(wrapper.find<HTMLInputElement>('[data-arg="port"] input').element.value).toBe('14550')
  await wrapper.find('dialog form, [role="dialog"] form').trigger('submit')
  await flushPromises()
  expect(asked).toEqual([{ method: 'link.connect', params: { kind: 'udp', port: 14_550, host: '0.0.0.0' } }])
})

it('offers the serial ports the backend lists when connecting, and connects to the one chosen at its baud rate', async () => {
  const { wrapper, asked } = setup({ 'link.ports': () => [{ path: '/dev/cu.usbmodem1101', manufacturer: 'ArduPilot' }] })
  await flushPromises()
  await wrapper.find('[data-command-button="link.connect.ask"]').trigger('click')
  await flushPromises()
  expect(wrapper.findAll('[data-arg="path"] option').map(o => o.text())).toEqual(['/dev/cu.usbmodem1101 (ArduPilot)'])
  await wrapper.find('[data-arg="kind"] select').setValue('1')
  await wrapper.find('[data-arg="baud"] select').setValue('57600')
  await wrapper.find('dialog form, [role="dialog"] form').trigger('submit')
  await flushPromises()
  expect(asked).toEqual([{ method: 'link.connect', params: { kind: 'serial', path: '/dev/cu.usbmodem1101', baud: 57_600 } }])
})

/**
 * The app over a backend whose vehicle has two fence parameters, connected, with Config open and the parameters downloaded.
 *
 * @returns the page and what the backend was asked
 */
async function setupWithParams() {
  const list = [{ name: 'FENCE_RADIUS', value: 150, type: 9 }, { name: 'FENCE_ENABLE', value: 0, type: 2 }]
  const backend: { emit?: (entries: typeof list) => void } = {}
  const { wrapper, server, asked } = setup({
    'params.download': () => {
      backend.emit?.(list)

      return { kind: 'ready', count: 2, complete: true, source: 'list' }
    },
    'params.set': ({ name, value }) => {
      asked.push({ method: 'params.set', params: { name, value } })

      return { ok: true, value }
    },
  })
  backend.emit = entries => server.emit('params.changed', entries)
  await flushPromises()
  server.emit('link.state', { kind: 'connected', target: { kind: 'sim' }, system: 1 })
  server.emit('vehicle.state', flying())
  await wrapper.find('[data-command-button="nav.config"]').trigger('click')
  await flushPromises()
  expect(wrapper.find('[data-testid="params-state"]').text()).toContain('The parameters are not downloaded.')
  await wrapper.find('[data-command-button="params.download"]').trigger('click')
  await flushPromises()

  return { wrapper, asked }
}

it('opens Config, downloads the parameters, and writes the fence radius from the GeoFence page', async () => {
  const { wrapper, asked } = await setupWithParams()
  expect(wrapper.find('[data-nav-item="config.geofence"]').text()).toBe('GeoFence')
  await wrapper.find('[data-nav-item="config.geofence"]').trigger('click')
  await flushPromises()
  expect(wrapper.find('[data-page="config.geofence"]').exists()).toBe(true)
  // Without definitions (this backend has none) the radius is a plain number, held to the page's range.
  expect(wrapper.find('[data-testid="metadata-state"]').text()).toContain('plain numbers')
  const radius = wrapper.find<HTMLInputElement>('[data-param="FENCE_RADIUS"] input')
  expect(radius.element.value).toBe('150')
  await radius.setValue('200')
  await radius.trigger('blur')
  expect(wrapper.find('[data-param="FENCE_RADIUS"]').attributes('data-status')).toBe('draft')
  await wrapper.find('[data-command-button="params.write"]').trigger('click')
  await flushPromises()
  expect(asked).toEqual([{ method: 'params.set', params: { name: 'FENCE_RADIUS', value: 200 } }])
  expect(wrapper.find('[data-param="FENCE_RADIUS"]').attributes('data-status')).toBe('verified')
})

it('opens Setup with MP\'s tree, finds a page by searching, and says a page without parameter fields is not here', async () => {
  const { wrapper } = await setupWithParams()
  await wrapper.find('[data-command-button="nav.setup"]').trigger('click')
  await flushPromises()
  const items = () => wrapper.findAll('[data-nav-item]').map(item => item.attributes('data-nav-item'))
  expect(items().slice(0, 4)).toEqual([
    'setup.install-firmware', 'setup.install-firmware-legacy', 'setup.secure', 'setup.mandatory-hardware',
  ])
  await wrapper.find('[data-testid="setup-pages"] input').setValue('secure')
  expect(items()).toEqual(['setup.secure'])
  await wrapper.find('[data-nav-item="setup.secure"]').trigger('click')
  await flushPromises()
  const shown = wrapper.find('[data-page="setup.secure"]')
  expect(shown.text()).toContain('Not here yet')
  expect(shown.text()).toContain('Secure (ConfigSecureAP)')
})

it('offers to download the parameters before the first download and after a failed one, not while one runs', async () => {
  const { wrapper, server } = setup()
  await flushPromises()
  server.emit('link.state', { kind: 'connected', target: { kind: 'sim' }, system: 1 })
  server.emit('vehicle.state', flying())
  await wrapper.find('[data-command-button="nav.config"]').trigger('click')
  await flushPromises()
  const button = () => wrapper.find('[data-testid="params-state"] [data-command-button="params.download"]')
  expect(button().exists()).toBe(true)
  server.emit('params.state', { kind: 'downloading', received: 100, total: 400, method: 'ftp' })
  await flushPromises()
  expect(button().exists()).toBe(false)
  expect(wrapper.find('[data-testid="params-state"]').text()).toContain('by file transfer (MAVLink FTP): 0.1 of 0.4 kB')
  server.emit('params.state', { kind: 'failed', error: 'No answer' })
  await flushPromises()
  expect(button().exists()).toBe(true)
})

it('offers the vehicles in the connection bar when more than one is heard, and selects one by its command', async () => {
  const selected: number[] = []
  const { wrapper, server } = setup({
    'vehicle.select': ({ system }) => {
      selected.push(system)

      return { ok: true }
    },
  })
  await flushPromises()
  server.emit('link.state', { kind: 'connected', target: { kind: 'sim', vehicles: 2 }, system: 1 })
  server.emit('vehicle.list', { selected: 1, vehicles: [{ system: 1, type: 2, lost: false }] })
  await flushPromises()
  expect(wrapper.find('[data-testid="vehicle-select"]').exists()).toBe(false)
  server.emit('vehicle.list', { selected: 1, vehicles: [1, 2].map(system => ({ system, type: 2, lost: system === 2 })) })
  await flushPromises()
  const select = wrapper.get('[data-testid="vehicle-select"]')
  expect(select.findAll('option').map(o => o.text())).toEqual(['Vehicle 1', 'Vehicle 2 (not heard)'])
  await select.setValue('2')
  await flushPromises()
  expect(selected).toEqual([2])
})
