// The app over a backend that answers in memory, for the tests of the screens: the workspace mounted over an in-memory server
// whose requests answer as an idle backend does unless the test says otherwise, what it was asked, and the vehicle heard from.
import { CONTRACT_VERSION, type Events, type LinkState, type LinkTarget, type Requests } from '@flight-deck/contract'
import { type Handlers, createServer, portPair } from '@flight-deck/ipc'
import { type VueWrapper, mount } from '@vue/test-utils'
import { afterEach } from 'vitest'
import Workspace from '../Workspace.vue'
import { unknownVehicle } from '../backend/vehicle'
import { createBackendClient } from '../backend/client'
import { i18n } from '../i18n'

const INFO = { name: 'Flight Deck', version: '0.0.0', contract: CONTRACT_VERSION, platform: 'test', arch: 'x' }

const mounted: VueWrapper[] = []

afterEach(() => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
  document.body.innerHTML = ''
})

/** The requests of a backend that has nothing to say: no link, no state, no messages, no parameters. */
const IDLE: Pick<Handlers<Requests>,
  'link.disconnect' | 'link.state' | 'link.ports' | 'vehicle.state' | 'vehicle.messages'
  | 'params.download' | 'params.state' | 'params.list' | 'params.set' | 'params.metadata' | 'params.defaults'> = {
  'link.disconnect': () => ({ kind: 'disconnected' }),
  'link.state': () => ({ kind: 'disconnected' }),
  'link.ports': () => [],
  'vehicle.state': () => unknownVehicle(),
  'vehicle.messages': () => [],
  'params.download': () => ({ kind: 'none' }),
  'params.state': () => ({ kind: 'none' }),
  'params.list': () => [],
  'params.set': ({ value }) => ({ ok: true, value }),
  'params.metadata': () => ({ kind: 'none', reasonKey: 'vehicle.notConnected' }),
  'params.defaults': () => null,
}

/**
 * The app over an in-memory backend that connects at once and notes what it was asked.
 *
 * @param overrides handlers in place of the idle ones
 * @returns the page, the backend and what it was asked
 */
export function setup(overrides: Partial<Handlers<Requests>> = {}) {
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
    ...overrides,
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
export function flying() {
  const at = Date.now()

  return {
    ...unknownVehicle(),
    heartbeat: { type: 2, autopilot: 3, mode: 5, modeName: 'LOITER', armed: false, systemStatus: 3, at },
    position: { lat: 52.2297, lon: 21.0122, altMsl: 110, altRel: 0, vn: 0, ve: 0, vd: 0, heading: 0, at },
  }
}

