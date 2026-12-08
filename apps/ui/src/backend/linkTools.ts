// The tools of the link as the UI has them: its messages, what is sent on, signing, and following a GPS.
import type {
  Aircraft, Component, ComponentParams, ControlOutcome, CotSetup, ParamSetOutcome, Shot, FollowState,
  HeardMessage, NmeaSetup, Output, OutputKind, OutputTarget, RegisterRead, Registers, SitlSetup, SitlState, ToolPort,
  TransponderSetup, TransponderState,
} from '@flight-deck/contract'
import { type Ref, type ShallowRef, ref, shallowRef } from 'vue'
import { type SettingReader, persisted } from '../settings'
import { type Moment, momentOf } from '../tools/recording'
import { type KeyStore, createKeys } from './keys'
import type { ToolClient } from './toolStores'

/** What is to be sent on, as it is typed. */
export interface OutputForm {
  /** What. */
  what: OutputKind
  /** How. */
  kind: OutputTarget['kind']
  /** The computer. */
  host: string
  /** Its port. */
  port: number
  /** The serial port. */
  serial: ToolPort
  /** Whether what comes back goes to the vehicle. */
  control: boolean
  /** How the vehicle is said for ATAK. */
  cot: CotSetup
  /** What is said as a GPS. */
  nmea: NmeaSetup
  /** Whether it is sent on as soon as the app starts. */
  atStart: boolean
}

/** The tools. */
export interface LinkToolStore {
  /** The messages of the link. */
  messages: ShallowRef<readonly HeardMessage[]>
  /** What is sent on. */
  outputs: ShallowRef<readonly Output[]>
  /** What is to be sent on: kept for the next start, but whether what comes back goes to the vehicle. */
  form: Ref<OutputForm>
  /** The other aircraft that are heard. */
  traffic: ShallowRef<readonly Aircraft[]>
  /** The pictures the vehicle has taken. */
  shots: ShallowRef<readonly Shot[]>
  /** How the simulation goes. */
  sitl: ShallowRef<SitlState>
  /** The simulation that is to be started. */
  sitlForm: Ref<SitlSetup>
  /** The passphrase as it is typed: kept nowhere. */
  passphrase: Ref<string>
  /** The passphrases that are kept, sealed. */
  keys: KeyStore
  /** What is recorded of the sensors, or null while nothing is. */
  recorded: ShallowRef<readonly Moment[] | null>
  /** The vehicle that follows a GPS. */
  follow: ShallowRef<FollowState>
  /** The GPS it is to follow, and how high. */
  followForm: ShallowRef<ToolPort & { alt: number, hz: number }>
  /** Looks at the messages, or no more. */
  look(on: boolean): Promise<ControlOutcome>
  /** Starts the simulation, or stops it. */
  setSitl(on: boolean): Promise<ControlOutcome>
  /** Reads registers of a device on a bus of the vehicle's. */
  registers(read: RegisterRead): Promise<Registers>
  /** The vehicle's components other than the autopilot. */
  components: ShallowRef<readonly Component[]>
  /** The parameters of the component that is read, or null. */
  componentParams: ShallowRef<ComponentParams | null>
  /** Reads a component's parameters. */
  readComponent(component: number): Promise<ControlOutcome>
  /** Sets a parameter of the component that was read last. */
  setComponent(name: string, value: number): Promise<ParamSetOutcome>
  /** How the transponder is (null: nothing is heard of it). */
  transponder: ShallowRef<TransponderState | null>
  /** Tells the transponder what to send. */
  transpond(setup: TransponderSetup): Promise<ControlOutcome>
  /** Asks for a message so many times a second. */
  rate(id: number, hz: number): Promise<ControlOutcome>
  /** Sends on what the form says. */
  send(): Promise<ControlOutcome>
  /** Stops sending something. */
  stopSending(id: number): Promise<ControlOutcome>
  /** Signs what is sent with the passphrase, or no more. */
  sign(on: boolean): Promise<ControlOutcome>
  /** Gives the vehicle the passphrase, or takes its own away. */
  giveKey(on: boolean): Promise<ControlOutcome>
  /** Has the vehicle follow the GPS, or no more. */
  setFollow(on: boolean): Promise<ControlOutcome>
}

/**
 * Where a form sends to.
 *
 * @param form the form
 * @returns the place, or null when something is missing
 */
export function outputTarget(form: OutputForm): OutputTarget | null {
  const { kind, host, port, serial } = form
  const target: Record<OutputTarget['kind'], OutputTarget | null> = {
    udp: { kind: 'udp', port },
    tcpserver: { kind: 'tcpserver', port },
    udpout: host === '' ? null : { kind: 'udpout', host, port },
    tcp: host === '' ? null : { kind: 'tcp', host, port },
    serial: serial.path === '' ? null : { kind: 'serial', ...serial },
  }

  return target[kind]
}

/** What is to be sent on at first. */
const FORM: OutputForm = {
  what: 'mavlink', kind: 'udpout', host: '127.0.0.1', port: 14_551, serial: { path: '', baud: 57_600 }, control: false,
  cot: { callsign: '', type: 'a-f-A-M-H-Q', seconds: 1 }, nmea: { sentences: ['GGA', 'RMC'], hz: 5 }, atStart: false,
}

/**
 * Reads what was to be sent on.
 *
 * @param raw the stored value
 * @returns the form, or undefined when it is not one
 */
export const readForm: SettingReader<OutputForm> = raw => {
  const form = { ...FORM, ...Object(raw) as Partial<OutputForm>, control: false }
  const sound = Object.entries(FORM).every(([name, value]) => typeof form[name as keyof OutputForm] === typeof value)
  const parts = [form.serial, form.cot, form.nmea, Object(form.nmea).sentences as unknown]
  const whole = sound && parts.every(part => typeof part === 'object' && part !== null)

  return whole && outputTarget(form) !== undefined ? form : undefined
}

/**
 * What is asked of the backend.
 *
 * @param client the client
 * @param refs what the user typed
 * @returns the requests
 */
function requestsOf(
  client: ToolClient, refs: Pick<LinkToolStore, 'form' | 'passphrase' | 'followForm' | 'sitlForm'>,
): Pick<
  LinkToolStore,
  'look' | 'setSitl' | 'registers' | 'transpond' | 'readComponent' | 'setComponent'
  | 'rate' | 'send' | 'stopSending' | 'sign' | 'giveKey' | 'setFollow'
> {
  return {
    look: on => client.request('inspect.look', { on }),
    setSitl: on => (on ? client.request('sitl.start', refs.sitlForm.value) : client.request('sitl.stop')),
    readComponent: component => client.request('component.read', { component }),
    setComponent: (name, value) => client.request('component.set', { name, value }),
    transpond: setup => client.request('transponder.set', setup),
    registers: read => client.request('device.read', read),
    rate: (id, hz) => client.request('inspect.rate', { id, hz }),
    send: () => {
      const { what, control, cot, nmea } = refs.form.value

      return client.request('output.start', {
        what, control, target: outputTarget(refs.form.value)!, ...what === 'cot' && { cot }, ...what === 'nmea' && { nmea },
      })
    },
    stopSending: id => client.request('output.stop', { id }),
    sign: on => client.request('signing.use', { passphrase: on ? refs.passphrase.value : '' }),
    giveKey: on => client.request('signing.give', { passphrase: on ? refs.passphrase.value : '' }),
    setFollow: on => (on ? client.request('follow.start', refs.followForm.value) : client.request('follow.stop')),
  }
}

/** The simulation at first. */
const SITL: SitlSetup = { program: '', model: 'quad', lat: 52.2297, lon: 21.0122, alt: 110, speedup: 1, defaults: '' }

const readSitl: SettingReader<SitlSetup> = raw => {
  const form = { ...SITL, ...Object(raw) as SitlSetup }
  const names = Object.keys(SITL) as (keyof SitlSetup)[]

  return names.every(name => typeof form[name] === typeof SITL[name]) ? form : undefined
}

/** What says that the window was loaded before. */
const BEGUN = 'flight-deck:output-begun'

/**
 * Sends on at once what is to be sent on as soon as the app starts (and not again when the window is loaded anew).
 *
 * @param store the tools
 * @returns the same
 */
function begun(store: LinkToolStore): LinkToolStore {
  const once = sessionStorage.getItem(BEGUN) === null
  sessionStorage.setItem(BEGUN, 'yes')

  if (once && store.form.value.atStart && outputTarget(store.form.value) !== null) {
    void store.send()
  }

  return store
}

/**
 * The tools over a backend client.
 *
 * @param client the client
 * @param offs takes what stops following it
 * @returns the store
 */
export function createLinkToolStore(client: ToolClient, offs: (() => void)[]): LinkToolStore {
  const refs = {
    messages: shallowRef<readonly HeardMessage[]>([]), outputs: shallowRef<readonly Output[]>([]),
    form: persisted(localStorage, 'flight-deck:output', FORM, readForm),
    passphrase: ref(''), keys: createKeys(), recorded: shallowRef<readonly Moment[] | null>(null),
    traffic: shallowRef<readonly Aircraft[]>([]), shots: shallowRef<readonly Shot[]>([]),
    components: shallowRef<readonly Component[]>([]), componentParams: shallowRef<ComponentParams | null>(null),
    transponder: shallowRef<TransponderState | null>(null), sitl: shallowRef<SitlState>({ running: false, lines: [] }),
    sitlForm: persisted(localStorage, 'flight-deck:sitl', SITL, readSitl),
    follow: shallowRef<FollowState>({ on: false, place: null, waiting: null }),
    followForm: shallowRef({ path: '', baud: 9600, alt: 10, hz: 1 }),
  }
  const follow = <T>(to: ShallowRef<T>) => (now: T): void => {
    to.value = now
  }
  offs.push(
    client.on('transponder.state', follow(refs.transponder)),
    client.on('component.list', follow(refs.components)),
    client.on('component.params', follow(refs.componentParams)),
    client.on('inspect.messages', now => {
      refs.messages.value = now
      refs.recorded.value &&= [...refs.recorded.value, momentOf(now)]
    }),
    client.on('output.list', follow(refs.outputs)),
    client.on('traffic.list', follow(refs.traffic)),
    client.on('shots.list', follow(refs.shots)),
    client.on('sitl.state', follow(refs.sitl)),
    client.on('follow.state', follow(refs.follow)),
  )

  return begun({ ...refs, ...requestsOf(client, refs) })
}
