// The stores of Setup's smaller tools: the RTK corrections, the compass/motor calibration, the terminal and the Bluetooth module.
import type {
  BluetoothSetup, CompassMotState, ControlOutcome, EspResult, EspSettings, RtkBase, RtkMessages, RtkReceiver, RtkSource, RtkState,
  RtkSystem, TerminalState, ToolPort, TrackerSetup, TrackerState,
} from '@flight-deck/contract'
import { type Ref, type ShallowRef, shallowRef } from 'vue'
import type { BackendClient } from './client'
import { type SavedBase, savedBases } from './rtkBases'

/** What the stores need of the backend client. */
export type ToolClient = Pick<BackendClient, 'request' | 'on'>

/** The systems of satellites. */
export const RTK_SYSTEMS: readonly RtkSystem[] = ['gps', 'glonass', 'galileo', 'beidou']

/** Where the corrections come from, as it is typed: the fields of every kind. */
export interface RtkForm {
  /** The kind of source. */
  kind: RtkSource['kind']
  /** The serial port. */
  serial: ToolPort
  /** What the GPS on it is set up as. */
  base: 'none' | 'survey' | 'fixed'
  /** Whose GPS it is. */
  receiver: RtkReceiver
  /** Whether a u-blox is given the port's speed. */
  setSpeed: boolean
  /** What the base tells of the satellites. */
  messages: RtkMessages
  /** How long it finds out where it is at least (s), and to how many metres. */
  seconds: number
  /**
   *
   */
  accuracy: number
  /** Where it is (the height in metres above the ellipsoid). */
  lat: number
  /**
   *
   */
  lon: number
  /**
   *
   */
  alt: number
  /** The computer or caster. */
  host: string
  /** Its port. */
  port: number
  /** The caster's stream. */
  mount: string
  /** The user's name there. */
  user: string
  /** The password: kept only while the app runs. */
  password: string
  /** Whether the caster is told where the vehicle is. */
  sendPosition: boolean
}

/** The RTK corrections. */
export interface RtkStore {
  /** Where they come from. */
  form: ShallowRef<RtkForm>
  /** How they go. */
  state: ShallowRef<RtkState>
  /** The places of bases that are saved. */
  bases: Ref<SavedBase[]>
  /** The name the next gets. */
  baseName: ShallowRef<string>
  /** Starts them. */
  start(): Promise<ControlOutcome>
  /** Stops them. */
  stop(): Promise<ControlOutcome>
  /** All that came from the source. */
  recorded(): Promise<Uint8Array>
}

/** The compass/motor calibration. */
export interface CompassMotStore {
  /** How it goes. */
  state: ShallowRef<CompassMotState>
  /** Starts it. */
  start(): Promise<ControlOutcome>
  /** Stops it. */
  stop(): Promise<ControlOutcome>
}

/** The terminal. */
export interface TerminalStore {
  /** Its port. */
  port: ShallowRef<ToolPort>
  /** Whether it is open. */
  state: ShallowRef<TerminalState>
  /** What the device said. */
  text: ShallowRef<string>
  /** Opens it. */
  open(): Promise<ControlOutcome>
  /** Closes it. */
  close(): Promise<ControlOutcome>
  /** Sends a line. */
  send(line: string): Promise<ControlOutcome>
  /** Takes away what was said. */
  clear(): void
}

/** The Bluetooth module's setup. */
export interface BluetoothStore {
  /** What it is to be. */
  setup: ShallowRef<BluetoothSetup>
  /** Whether it is being set up. */
  busy: ShallowRef<boolean>
  /** Sets it up. */
  save(): Promise<ControlOutcome>
}

/** The most of the terminal's text that is kept. */
const MOST_TEXT = 100_000

/**
 * The source over the network.
 *
 * @param form what was typed
 * @returns the source; null when something is missing
 */
function networkSource(form: RtkForm): RtkSource | null {
  const { kind, port, user, password, sendPosition } = form
  const [host, mount] = [form.host.trim(), form.mount.trim()]
  // Over UDP it may be anyone.
  const sources = {
    udp: { kind: 'udp' as const, host, port }, serial: null, tcp: { kind: 'tcp' as const, host, port },
    ntrip: mount === '' ? null : { kind: 'ntrip' as const, host, port, mount, user, password, sendPosition },
  }

  return kind !== 'udp' && host === '' ? null : sources[kind]
}

/**
 * What the GPS on the serial port is set up as.
 *
 * @param form what was typed
 * @returns it (nothing: it is left as it is), or null when something is missing
 */
function baseOf(form: RtkForm): { base?: RtkBase } | null {
  const { seconds, accuracy, lat, lon, alt } = form
  const bases: Record<RtkForm['base'], { base?: RtkBase }> = {
    none: {}, survey: { base: { kind: 'survey', seconds, accuracy } }, fixed: { base: { kind: 'fixed', lat, lon, alt } },
  }
  const whole = { none: true, survey: Math.min(seconds, accuracy) > 0, fixed: Math.hypot(lat, lon) > 0 }

  return whole[form.base] ? bases[form.base] : null
}

/**
 * Where the corrections come from.
 *
 * @param form what was typed
 * @returns the source; null when something is missing
 */
export function rtkSource(form: RtkForm): RtkSource | null {
  if (form.kind !== 'serial') {
    return networkSource(form)
  }

  const base = baseOf(form)
  if (form.serial.path === '' || base === null) {
    return null
  }

  return { kind: 'serial', ...form.serial, ...base, receiver: form.receiver, setSpeed: form.setSpeed, messages: form.messages }
}

/**
 * The RTK corrections over a backend client.
 *
 * @param client the client
 * @param offs takes what stops following it
 * @returns the store
 */
export function createRtkStore(client: ToolClient, offs: (() => void)[]): RtkStore {
  const form = shallowRef<RtkForm>({
    kind: 'serial', serial: { path: '', baud: 115_200 }, base: 'none', receiver: 'ublox', setSpeed: false,
    messages: { systems: RTK_SYSTEMS, short: false },
    seconds: 60, accuracy: 2, lat: 0, lon: 0, alt: 0,
    host: '', port: 2101, mount: '', user: '', password: '',
    sendPosition: false,
  })
  const state = shallowRef<RtkState>({ phase: 'off', bytes: 0, dropped: 0, messages: {}, heard: {}, satellites: {} })
  offs.push(client.on('rtk.state', now => {
    state.value = now
  }))

  return {
    form,
    state,
    bases: savedBases(),
    baseName: shallowRef(''),
    start: () => {
      const source = rtkSource(form.value)

      return source === null
        ? Promise.resolve({ ok: false, reasonKey: 'rtk.reason.missing' })
        : client.request('rtk.start', source)
    },
    stop: () => client.request('rtk.stop'),
    recorded: () => client.request('rtk.recorded'),
  }
}

/**
 * The compass/motor calibration over a backend client.
 *
 * @param client the client
 * @param offs takes what stops following it
 * @returns the store
 */
export function createCompassMotStore(client: ToolClient, offs: (() => void)[]): CompassMotStore {
  const state = shallowRef<CompassMotState>({ phase: 'idle', samples: [], compensation: null })
  offs.push(client.on('cal.compassmot', now => {
    state.value = now
  }))

  return {
    state, start: () => client.request('cal.compassmot.start'), stop: () => client.request('cal.compassmot.stop'),
  }
}

/**
 * The terminal over a backend client.
 *
 * @param client the client
 * @param offs takes what stops following it
 * @returns the store
 */
export function createTerminalStore(client: ToolClient, offs: (() => void)[]): TerminalStore {
  const port = shallowRef<ToolPort>({ path: '', baud: 115_200 })
  const state = shallowRef<TerminalState>({ path: null })
  const text = shallowRef('')
  offs.push(client.on('terminal.state', now => {
    state.value = now
  }), client.on('terminal.data', said => {
    text.value = (text.value + said.text).slice(-MOST_TEXT)
  }))

  return {
    port,
    state,
    text,
    open: () => client.request('terminal.open', port.value),
    close: () => client.request('terminal.close'),
    // (a radio takes `+++` only by itself)
    send: line => client.request('terminal.write', { text: line === '+++' ? line : `${line}\r\n` }),
    clear: () => {
      text.value = ''
    },
  }
}

/**
 * The Bluetooth module's setup over a backend client.
 *
 * @param client the client
 * @returns the store
 */
export function createBluetoothStore(client: ToolClient): BluetoothStore {
  const setup = shallowRef<BluetoothSetup>({ path: '', name: 'ArduPilot', pin: '1234', moduleBaud: 57_600 })
  const busy = shallowRef(false)

  return {
    setup,
    busy,
    save: async () => {
      busy.value = true

      try {
        return await client.request('bluetooth.setup', setup.value)
      } finally {
        busy.value = false
      }
    },
  }
}

/** The antenna tracker. */
export interface TrackerStore {
  /** What it is. */
  setup: ShallowRef<TrackerSetup>
  /** How it goes. */
  state: ShallowRef<TrackerState>
  /** Starts it. */
  start(): Promise<ControlOutcome>
  /** Stops it. */
  stop(): Promise<ControlOutcome>
  /** Looks for where the radio hears best. */
  find(): Promise<ControlOutcome>
  /** Turns an axis's centre by so many degrees. */
  trim(axis: 'pan' | 'tilt', degrees: number): Promise<ControlOutcome>
}

/** An axis as Mission Planner has it at first. */
const AXIS = { pulses: 1000, centre: 1500, trim: 0, reverse: false, speed: 0, accel: 5 }

/**
 * The antenna tracker over a backend client.
 *
 * @param client the client
 * @param offs takes what stops following it
 * @returns the store
 */
export function createTrackerStore(client: ToolClient, offs: (() => void)[]): TrackerStore {
  const setup = shallowRef<TrackerSetup>({
    path: '', baud: 57_600, kind: 'maestro', pan: { ...AXIS, range: 360 }, tilt: { ...AXIS, range: 90 },
  })
  const state = shallowRef<TrackerState>({ on: false, pan: null, tilt: null })
  offs.push(client.on('tracker.state', now => {
    if (now.found !== undefined && state.value.finding === true) {
      setup.value = { ...setup.value, pan: { ...setup.value.pan, trim: now.found } }
    }
    state.value = now
  }))

  return {
    setup, state, start: () => client.request('tracker.start', setup.value), stop: () => client.request('tracker.stop'),
    find: () => client.request('tracker.find'),
    trim: (axis, degrees) => {
      setup.value = { ...setup.value, [axis]: { ...setup.value[axis], trim: setup.value[axis].trim + degrees } }

      return client.request('tracker.trim', { pan: setup.value.pan.trim, tilt: setup.value.tilt.trim })
    },
  }
}

/** The WiFi bridge. */
export interface EspStore {
  /** Its settings as they are typed; null until they were read. */
  settings: ShallowRef<EspSettings | null>
  /** Whether it is being talked to. */
  busy: ShallowRef<boolean>
  /** Reads them. */
  load(): Promise<EspResult>
  /** Writes them. */
  save(): Promise<ControlOutcome>
  /** Gives it the settings it was made with. */
  reset(): Promise<ControlOutcome>
}

/**
 * The WiFi bridge over a backend client.
 *
 * @param client the client
 * @returns the store
 */
export function createEspStore(client: ToolClient): EspStore {
  const settings = shallowRef<EspSettings | null>(null)
  const busy = shallowRef(false)
  const during = async <T>(work: () => Promise<T>): Promise<T> => {
    busy.value = true

    try {
      return await work()
    } finally {
      busy.value = false
    }
  }

  return {
    settings,
    busy,
    load: () => during(async () => {
      const result = await client.request('esp.load')
      settings.value = result.ok ? result.settings : null

      return result
    }),
    save: () => during(() => client.request('esp.save', settings.value!)),
    reset: () => during(() => client.request('esp.reset')),
  }
}
