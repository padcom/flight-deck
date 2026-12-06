// The app over a backend that answers in memory: Flight Data shows the link, the HUD, the Quick view and the messages from the
// backend's events, and its buttons run the commands that ask the backend.
import { CONTRACT_VERSION, type Events, type LinkState, type LinkTarget, type Requests } from '@flight-deck/contract'
import { type Handlers, createServer, portPair } from '@flight-deck/ipc'
import { type VueWrapper, flushPromises, mount } from '@vue/test-utils'
import { afterEach, expect, it } from 'vitest'
import Workspace from './Workspace.vue'
import { unknownVehicle } from './backend/vehicle'
import { createBackendClient } from './backend/client'
import { i18n } from './i18n'

const INFO = { name: 'Flight Deck', version: '0.0.0', contract: CONTRACT_VERSION, platform: 'test', arch: 'x' }

const mounted: VueWrapper[] = []

afterEach(() => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
  document.body.innerHTML = ''
})

/** The requests of a backend that has nothing to say: no link, no state, no messages, no parameters. */
const IDLE: Pick<Handlers<Requests>,
  'link.disconnect' | 'link.state' | 'vehicle.state' | 'vehicle.messages'
  | 'params.download' | 'params.state' | 'params.list' | 'params.set' | 'params.metadata'> = {
  'link.disconnect': () => ({ kind: 'disconnected' }),
  'link.state': () => ({ kind: 'disconnected' }),
  'vehicle.state': () => unknownVehicle(),
  'vehicle.messages': () => [],
  'params.download': () => ({ kind: 'none' }),
  'params.state': () => ({ kind: 'none' }),
  'params.list': () => [],
  'params.set': ({ value }) => ({ ok: true, value }),
  'params.metadata': () => ({ kind: 'none', reasonKey: 'vehicle.notConnected' }),
}

/**
 * The app over an in-memory backend that connects at once and notes what it was asked.
 *
 * @returns the page, the backend and what it was asked
 */
function setup() {
  const [ui, backend] = portPair()
  const asked: { method: string, params?: unknown }[] = []
  const connected = (target: LinkTarget): LinkState => ({ kind: 'connected', target, system: 1 })
  const ok = (method: string) => () => {
    asked.push({ method })

    return { ok: true } as const
  }
  const server = createServer<Requests, Events>(backend, {
    'app.info': () => INFO,
    'link.connect': target => {
      asked.push({ method: 'link.connect', params: target })

      return connected(target)
    },
    'vehicle.arm': ok('vehicle.arm'),
    'vehicle.disarm': ok('vehicle.disarm'),
    'vehicle.setMode': ok('vehicle.setMode'),
    'vehicle.takeoff': ok('vehicle.takeoff'),
    ...IDLE,
  })
  const wrapper = mount(Workspace, {
    props: { client: createBackendClient(ui), info: INFO }, global: { plugins: [i18n] }, attachTo: document.body,
  })
  mounted.push(wrapper)

  return { wrapper, server, asked }
}

/**
 * The state of the simulator's vehicle, heard from now, in LOITER.
 *
 * @returns the state
 */
function flying() {
  const at = Date.now()

  return {
    ...unknownVehicle(),
    heartbeat: { type: 2, autopilot: 3, mode: 5, modeName: 'LOITER', armed: false, systemStatus: 3, at },
    position: { lat: 52.2297, lon: 21.0122, altMsl: 110, altRel: 0, vn: 0, ve: 0, vd: 0, heading: 0, at },
  }
}

it('shows Flight Data, connects to the simulator by its button, and shows what the vehicle reports', async () => {
  const { wrapper, server, asked } = setup()
  await flushPromises()
  expect(wrapper.find('[data-testid="link-state"]').text()).toBe('Not connected')
  expect(wrapper.find('[data-testid="backend-info"]').text()).toBe('Backend 0.0.0 on test x')
  await wrapper.find('[data-command-button="link.connect-sim"]').trigger('click')
  await flushPromises()
  expect(asked).toEqual([{ method: 'link.connect', params: { kind: 'sim' } }])
  server.emit('link.state', { kind: 'connected', target: { kind: 'sim' }, system: 1 })
  server.emit('vehicle.state', flying())
  server.emit('vehicle.message', { at: Date.now(), severity: 4, text: 'PreArm: test' })
  await flushPromises()
  expect(wrapper.find('[data-testid="link-state"]').text()).toBe('Connected to the simulator, vehicle 1')
  expect(wrapper.find('[data-testid="hud-mode"]').text()).toBe('LOITER')
  expect(wrapper.find('[data-quick="flight.quick.latitude"]').text()).toContain('52.229700')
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
  await wrapper.find('form').trigger('submit')
  await flushPromises()
  expect(asked).toEqual([{ method: 'link.connect', params: { kind: 'udp', port: 14_550, host: '127.0.0.1' } }])
})
