// The app over a backend that answers in memory, for the tests of the screens: the workspace mounted over an in-memory server
// whose requests answer as an idle backend does unless the test says otherwise, what it was asked, and the vehicle heard from.
import { createMemoryHistory } from 'vue-router'
import { createAppRouter } from '../router'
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
  'link.disconnect' | 'link.telemetry' | 'link.rates' | 'link.settings' | 'link.find' | 'traffic.source'
  | 'link.state' | 'link.ports' | 'vehicle.list' | 'vehicle.select' | 'vehicle.state' | 'vehicle.messages'
  | 'params.download' | 'params.state' | 'params.list' | 'params.set' | 'params.metadata' | 'params.defaults'
  | 'params.read' | `definitions.${'missing' | 'versions' | 'download'}`> = {
  'definitions.missing': () => false,
  'definitions.versions': () => ({}),
  'definitions.download': () => ({ ok: true }),
  'link.disconnect': () => ({ kind: 'disconnected' }),
  'link.telemetry': () => ({ ok: true }),
  'link.rates': rates => rates,
  'traffic.source': () => null,
  'link.settings': () => null,
  'link.find': () => null,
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
  'params.read': ({ names }) => names.length,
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
    'firmware.defaults': () => ({ ok: true, data: new Uint8Array(0) }),
    'firmware.cancel': ok('firmware.cancel'),
    'firmware.state': () => ({ phase: 'idle', progress: 0, erased: false }),
    'cal.compassmot.start': ok('cal.compassmot.start'),
    'cal.compassmot.stop': ok('cal.compassmot.stop'),
    'cal.compassmot.state': () => ({ phase: 'idle', samples: [], compensation: null }),
    'mission.read': () => ({ ok: true, items: [] }),
    'mission.write': ok('mission.write'),
    'mission.stop': ok('mission.stop'),
  }
}

/** Setup's tools. */
type Tool
  = 'rehearsal' | 'sitl' | 'inspect' | 'output' | 'signing' | 'follow' | 'around' | 'passthrough' | 'base' | 'ble'
    | 'remoteId' | 'transponder' | 'component' | 'map' | 'terrain' | 'log' | 'logs' | 'replay'
    | 'recordings'
    | 'sik' | 'rtk' | 'terminal' | 'bluetooth' | 'tracker' | 'esp' | 'osd' | 'device'
    | 'cubeid' | 'flow' | 'scripting' | 'can' | 'ftp'

/** Their requests. */
type ToolRequests = Extract<keyof Requests, `${Tool}.${string}` | 'params.frames' | 'params.frame'>

/** The requests that are noted and done. */
const DONE_REQUESTS = [
  'rtk.start',
  'rtk.stop',
  'terminal.open',
  'terminal.close',
  'terminal.write',
  'tracker.start',
  'tracker.stop',
  'tracker.trim',
  'tracker.find',
  'transponder.set',
  'component.read',
  'osd.slot',
  'device.read',
  'sik.update',
  'esp.save',
  'esp.reset',
  'rehearsal.start',
  'rehearsal.stop',
  'sitl.start',
  'sitl.stop',
  'inspect.look',
  'inspect.rate',
  'output.start',
  'output.stop',
  'signing.use',
  'signing.give',
  'follow.start',
  'follow.stop',
  'around.look',
  'passthrough.start',
  'passthrough.stop',
  'ble.heard',
  'ble.ended',
  'base.start',
  'base.stop',
  'remoteId.start',
  'remoteId.stop',
  'remoteId.emergency',
  'replay.load',
  'replay.play',
  'replay.seek',
  'log.close',
  'logs.erase',
  'logs.stop',
  'ftp.write',
  'ftp.remove',
  'ftp.mkdir',
  'ftp.rename',
  'ftp.stop',
  'can.start',
  'can.stop',
  'can.write',
  'can.restart',
  'can.update',
  'can.updateOnline',
  'can.look',
  'can.share',
  'cubeid.start',
  'cubeid.stop',
  'flow.start',
  'flow.stop',
  'scripting.stop',
  'bluetooth.setup',
  'sik.save',
  'sik.watch',
  'sik.unwatch',
  'sik.reset',
  'sik.key',
  'sik.failsafe',
] as const

/** Their handlers. */
type Done = Record<typeof DONE_REQUESTS[number], () => { ok: true }>

/** No log is open. */
const NO_LOGS = {
  'log.open': () => ({ ok: false, reasonKey: 'logs.reason.none' }),
  'log.graph': () => ({ ok: false, reasonKey: 'logs.reason.none' }),
  'log.rows': () => [],
  'log.places': () => [],
  'log.describe': () => ({}),
  'map.kIndex': () => null,
  'component.set': ({ value }: { value: number }) => ({ ok: true as const, value }),
  'log.anonymize': () => ({ ok: false, reasonKey: 'logs.reason.none' }),
  'log.convert': () => ({ ok: true, data: new Uint8Array(0) }),
  'log.folder': () => 'Copter/1',
  'log.inside': () => [],
  'log.export': () => ({ ok: false, reasonKey: 'logs.reason.none' }),
  'log.spectrogram': () => ({ ok: false, reasonKey: 'logs.reason.none' }),
  'log.spectrum': () => ({ ok: false, reasonKey: 'logs.reason.none' }),
} satisfies Partial<Handlers<Requests>>

/** The maps of a backend that has none. */
const NO_MAPS: Pick<
  Handlers<Requests>, `terrain.${'card' | 'make'}` | `map.${'airports' | 'empty' | 'find' | 'layers' | 'picture'}`
  | 'params.frames' | 'params.frame'
> = {
  'terrain.card': () => [],
  'terrain.make': () => [],
  'map.airports': () => [],
  'map.empty': () => ({ ok: true }),
  'map.find': () => [],
  'params.frames': () => [],
  'params.frame': () => null,
  'map.layers': () => [],
  'map.picture': () => null,
}

/**
 * The tools of a backend where none runs, and whose commands are noted and done.
 *
 * @param ok what notes a command and answers it done
 * @returns the handlers
 */
function toolHandlers(ok: (method: string) => () => { ok: true }): Pick<Handlers<Requests>, ToolRequests> {
  return {
    ...Object.fromEntries(DONE_REQUESTS.map(method => [method, ok(method)])) as Done,
    'rtk.recorded': () => new Uint8Array(0),
    'rtk.state': () => ({ phase: 'off', bytes: 0, dropped: 0, messages: {}, heard: {}, satellites: {} }),
    'terminal.state': () => ({ path: null }),
    'esp.load': () => ({ ok: false, reasonKey: 'esp.reason.none' }),
    ...NO_LOGS,
    'recordings.list': () => [],
    'recordings.read': () => ({ ok: false, reasonKey: 'logs.reason.noSuch' }),
    'map.tile': () => ({ ok: false, code: 'UNAVAILABLE' }),
    'terrain.heights': () => [],
    'map.file': () => null,
    ...NO_MAPS,
    'logs.list': () => ({ ok: true, logs: [] }),
    'logs.download': () => ({ ok: false, reasonKey: 'logs.reason.none' }),
    'ftp.list': () => ({ ok: true, entries: [] }),
    'ftp.sum': () => ({ ok: true, sum: 0x1a2b }),
    'ftp.read': () => ({ ok: true, data: new Uint8Array(0) }),
    'can.params': () => ({ ok: true, params: [] }),
    'device.read': () => ({ ok: true, data: [1] }),
    'osd.slots': () => ({ ok: true, slots: [] }),
    'sik.load': () => ({ ok: false, reasonKey: 'sik.reason.noRadio' }),
  }
}

/** The requests that have the vehicle do something. */
type Doing = 'vehicle.arm' | 'vehicle.disarm' | 'vehicle.setMode' | 'vehicle.takeoff' | 'vehicle.act'

/**
 * A vehicle that does what it is asked.
 *
 * @param ok what notes a command and answers it done
 * @returns the handlers
 */
function vehicleHandlers(ok: (method: string) => () => { ok: true }): Pick<Handlers<Requests>, Doing> {
  return {
    'vehicle.arm': ok('vehicle.arm'),
    'vehicle.disarm': ok('vehicle.disarm'),
    'vehicle.setMode': ok('vehicle.setMode'),
    'vehicle.takeoff': ok('vehicle.takeoff'),
    'vehicle.act': ok('vehicle.act'),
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
    ...vehicleHandlers(ok),
    ...calibrationHandlers(ok),
    ...toolHandlers(ok),
    ...IDLE,
    ...overrides,
  })
  const wrapper = mount(Workspace, {
    props: { client: createBackendClient(ui), info: INFO }, global: { plugins: [i18n, createAppRouter(createMemoryHistory())] },
    attachTo: document.body,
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

