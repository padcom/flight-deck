// The app over a backend that answers in memory, for the tests of the screens: the workspace mounted over an in-memory server
// whose requests answer as an idle backend does unless the test says otherwise, what it was asked, and the vehicle heard from.
import {
  CONTRACT_VERSION, type Events, type LinkState, type LinkTarget, type Requests, type VehicleUpdate,
} from '@flight-deck/contract'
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

/** The requests of a backend that has nothing to say: no link, no vehicles, no state, no messages, no parameters. */
const IDLE: Pick<Handlers<Requests>,
  'link.disconnect' | 'link.state' | 'link.ports' | 'vehicle.list' | 'vehicle.select' | 'vehicle.state' | 'vehicle.messages'
  | 'params.download' | 'params.state' | 'params.list' | 'params.set' | 'params.metadata' | 'params.defaults'> = {
  'link.disconnect': () => ({ kind: 'disconnected' }),
  'link.state': () => ({ kind: 'disconnected' }),
  'link.ports': () => [],
  'vehicle.list': () => ({ selected: null, vehicles: [] }),
  'vehicle.select': ({ system }) => ({ ok: false, reasonKey: 'vehicle.unknown', reasonParams: { system } }),
  'vehicle.state': () => unknownVehicle(),
  'vehicle.messages': () => [],
  'params.download': () => ({ kind: 'none' }),
  'params.state': () => ({ kind: 'none' }),
  'params.list': () => [],
  'params.set': ({ value }) => ({ ok: true, value }),
  'params.metadata': () => ({ kind: 'none', reasonKey: 'vehicle.notConnected' }),
  'params.defaults': () => null,
}

/** The calibrations' requests. */
type CalibrationRequests = 'vehicle.reboot' | 'motor.test' | 'motor.stop' | Extract<keyof Requests,
  `cal.${string}` | `mission.${string}` | `firmware.${string}`>

/**
 * The calibrations of a backend where none runs, and whose commands are noted and done.
 *
 * @param ok what notes a command and answers it done
 * @returns the handlers
 */
function calibrationHandlers(ok: (method: string) => () => { ok: true }): Pick<Handlers<Requests>, CalibrationRequests> {
  return {
    'vehicle.reboot': ok('vehicle.reboot'),
    'motor.test': ok('motor.test'),
    'motor.stop': ok('motor.stop'),
    'cal.accel.start': ok('cal.accel.start'),
    'cal.accel.next': ok('cal.accel.next'),
    'cal.accel.cancel': ok('cal.accel.cancel'),
    'cal.accel.level': ok('cal.accel.level'),
    'cal.accel.simple': ok('cal.accel.simple'),
    'cal.accel.state': () => ({ phase: 'idle', position: null, done: [] }),
    'cal.compass.start': ok('cal.compass.start'),
    'cal.compass.accept': ok('cal.compass.accept'),
    'cal.compass.cancel': ok('cal.compass.cancel'),
    'cal.compass.state': () => ({ phase: 'idle', compasses: [] }),
    'firmware.catalog': () => ({ ok: true, boards: [], likely: [], sure: null }),
    'firmware.releases': () => [],
    'firmware.flash': ok('firmware.flash'),
    'firmware.cancel': ok('firmware.cancel'),
    'firmware.state': () => ({ phase: 'idle', progress: 0, erased: false }),
    'cal.compassmot.start': ok('cal.compassmot.start'),
    'cal.compassmot.stop': ok('cal.compassmot.stop'),
    'cal.compassmot.state': () => ({ phase: 'idle', samples: [], compensation: null }),
    'mission.read': () => ({ ok: true, items: [] }),
    'mission.write': ok('mission.write'),
  }
}

/** Setup's tools. */
type Tool = 'sik' | 'rtk' | 'terminal' | 'bluetooth' | 'joystick' | 'tracker' | 'esp' | 'cubeid' | 'flow' | 'scripting' | 'can'

/** Their requests. */
type ToolRequests = Extract<keyof Requests, `${Tool}.${string}`>

/**
 * The tools of a backend where none runs, and whose commands are noted and done.
 *
 * @param ok what notes a command and answers it done
 * @returns the handlers
 */
function toolHandlers(ok: (method: string) => () => { ok: true }): Pick<Handlers<Requests>, ToolRequests> {
  return {
    'rtk.start': ok('rtk.start'),
    'rtk.stop': ok('rtk.stop'),
    'rtk.state': () => ({ phase: 'off', bytes: 0, dropped: 0, messages: {} }),
    'terminal.open': ok('terminal.open'),
    'terminal.close': ok('terminal.close'),
    'terminal.write': ok('terminal.write'),
    'terminal.state': () => ({ path: null }),
    'joystick.start': ok('joystick.start'),
    'joystick.sticks': ok('joystick.sticks'),
    'joystick.stop': ok('joystick.stop'),
    'tracker.start': ok('tracker.start'),
    'tracker.stop': ok('tracker.stop'),
    'esp.load': () => ({ ok: false, reasonKey: 'esp.reason.none' }),
    'esp.save': ok('esp.save'),
    'can.start': ok('can.start'),
    'can.stop': ok('can.stop'),
    'can.params': () => ({ ok: true, params: [] }),
    'can.write': ok('can.write'),
    'can.restart': ok('can.restart'),
    'cubeid.start': ok('cubeid.start'),
    'cubeid.stop': ok('cubeid.stop'),
    'flow.start': ok('flow.start'),
    'flow.stop': ok('flow.stop'),
    'scripting.stop': ok('scripting.stop'),
    'bluetooth.setup': ok('bluetooth.setup'),
    'sik.load': () => ({ ok: false, reasonKey: 'sik.reason.noRadio' }),
    'sik.save': ok('sik.save'),
    'sik.reset': ok('sik.reset'),
  }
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
    ...calibrationHandlers(ok),
    ...toolHandlers(ok),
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
 * The state of the simulator's vehicle (system 1), heard from now, in LOITER, as the `vehicle.state` event says it.
 *
 * @returns the event's payload
 */
export function flying(): VehicleUpdate {
  const at = Date.now()

  return {
    system: 1,
    state: {
      ...unknownVehicle(),
      heartbeat: { type: 2, autopilot: 3, mode: 5, modeName: 'LOITER', armed: false, systemStatus: 3, at },
      position: { lat: 52.2297, lon: 21.0122, altMsl: 110, altRel: 0, vn: 0, ve: 0, vd: 0, heading: 0, at },
    },
  }
}

