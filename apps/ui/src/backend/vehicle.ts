// The vehicle as the UI sees it: the link, the vehicles heard on it and the selected one, the selected vehicle's state and its
// messages, kept up to date by the backend's events (the reactive path), and the requests that act on it (on the selected
// vehicle: the backend's selection is the one there is). Screens read these refs; commands call the actions. Another vehicle
// selected, its state and messages are asked for at once; a link that ends leaves the last ones as they were.
import { injectable } from '../injectable'
import type {
  ControlOutcome, LinkState, LinkTarget, SerialPortInfo, VehicleInfo, VehicleList, VehicleAction, VehicleMessage, VehicleState,
} from '@flight-deck/contract'
import { type Ref, type ShallowRef, ref, shallowRef } from 'vue'
import type { BackendClient } from './client'

/** How many messages the UI keeps. */
export const MESSAGES_SHOWN = 500

/** The vehicle, for the screens and the commands. */
export interface VehicleStore {
  /** The link. */
  link: Ref<LinkState>
  /** The vehicles heard on the link, in the order they were heard. */
  vehicles: ShallowRef<readonly VehicleInfo[]>
  /** The selected vehicle's system id (null: none). */
  selected: Ref<number | null>
  /** What is known of the selected vehicle (replaced whole on each update). */
  state: ShallowRef<VehicleState>
  /** Its messages, oldest first. */
  messages: ShallowRef<readonly VehicleMessage[]>
  /** Connects to a target. */
  connect(target: LinkTarget): Promise<LinkState>
  /** Drops the link. */
  disconnect(): Promise<LinkState>
  /** The serial ports of the computer the backend runs on. */
  ports(): Promise<SerialPortInfo[]>
  /** Asks the vehicles for their telemetry again. */
  askAgain(): Promise<ControlOutcome>
  /** Looks for a vehicle on them; null when there is none. */
  find(): Promise<LinkTarget | null>
  /** Arms the motors. */
  arm(): Promise<ControlOutcome>
  /** Disarms the motors. */
  disarm(): Promise<ControlOutcome>
  /** Changes the flight mode. */
  setMode(mode: number): Promise<ControlOutcome>
  /** Has the vehicle do something. */
  act(action: VehicleAction): Promise<ControlOutcome>
  /** Takes off to an altitude above home (m). */
  takeoff(altitude: number): Promise<ControlOutcome>
  /** Spins one motor for a moment. */
  testMotor(spin: { motor: number, throttle: number, seconds: number }): Promise<ControlOutcome>
  /** Stops the motor test. */
  stopMotor(): Promise<ControlOutcome>
  /** Selects the vehicle the requests act on. */
  select(system: number): Promise<ControlOutcome>
  /** Stops following the backend. */
  dispose(): void
}

/**
 * The state before anything is known.
 *
 * @returns it
 */
export function unknownVehicle(): VehicleState {
  return {
    heartbeat: null, attitude: null, position: null, hud: null, battery: null, gps: null, home: null, rc: null, values: {},
  }
}

/** The store's refs, and how many events of the selected vehicle's state and messages were taken. */
interface Refs extends Pick<VehicleStore, 'link' | 'vehicles' | 'selected' | 'state' | 'messages'> {
  /** The events taken: an answer asked for before the last of them is older than it, and is dropped. */
  taken: { state: number, messages: number }
}

/** What the backend answered about a vehicle, and the events taken when it was asked. */
interface Answer {
  /** The vehicle's system id. */
  system: number
  /** The events taken when it was asked. */
  before: Refs['taken']
  /** Its state. */
  state: VehicleState
  /** Its messages. */
  messages: VehicleMessage[]
}

/**
 * Takes the answers about a vehicle that is still the selected one, unless an event said newer since they were asked for.
 *
 * @param refs the store's refs
 * @param answer the answers
 */
function settle(refs: Refs, answer: Answer): void {
  const fresh = (what: keyof Refs['taken']): boolean => refs.selected.value === answer.system
    && refs.taken[what] === answer.before[what]
  if (fresh('state')) {
    refs.state.value = answer.state
  }
  if (fresh('messages')) {
    refs.messages.value = answer.messages
  }
}

/**
 * Asks for the selected vehicle's state and messages (none selected: they stay as they were). What the events said meanwhile
 * is newer, and stays.
 *
 * @param client the backend client
 * @param refs the store's refs
 */
async function catchUpVehicle(client: BackendClient, refs: Refs): Promise<void> {
  const system = refs.selected.value
  if (system === null) {
    return
  }
  const before = { ...refs.taken }
  const [state, messages] = await Promise.all([
    client.request('vehicle.state', { system }), client.request('vehicle.messages', { system }),
  ])
  settle(refs, { system, before, state, messages })
}

/**
 * Takes the selected vehicle: another one, its state and messages are asked for.
 *
 * @param client the backend client
 * @param refs the store's refs
 * @param system its system id (null: none; the last state and messages stay)
 */
function choose(client: BackendClient, refs: Refs, system: number | null): void {
  if (system !== refs.selected.value) {
    refs.selected.value = system
    void catchUpVehicle(client, refs)
  }
}

/**
 * Takes the vehicles heard and the selected one.
 *
 * @param client the backend client
 * @param refs the store's refs
 * @param list the vehicles and the selected one
 */
function takeList(client: BackendClient, refs: Refs, list: VehicleList): void {
  refs.vehicles.value = list.vehicles
  choose(client, refs, list.selected)
}

/**
 * Takes the link: connected or lost, it says which vehicle is selected too.
 *
 * @param client the backend client
 * @param refs the store's refs
 * @param link the link
 */
function takeLink(client: BackendClient, refs: Refs, link: LinkState): void {
  refs.link.value = link

  if (link.kind === 'connected' || link.kind === 'lost') {
    choose(client, refs, link.system)
  }
}

/**
 * Fills the refs with what the backend knows now (it may know more than the events said: the UI may start late).
 *
 * @param client the backend client
 * @param refs the store's refs
 */
async function catchUp(client: BackendClient, refs: Refs): Promise<void> {
  const [link, list] = await Promise.all([client.request('link.state'), client.request('vehicle.list')])
  takeList(client, refs, list)
  takeLink(client, refs, link)
}

/**
 * Follows the backend's events: the link, the vehicles, and the selected vehicle's state and messages.
 *
 * @param client the backend client
 * @param refs the store's refs
 * @returns the functions that stop following
 */
function follow(client: BackendClient, refs: Refs): (() => void)[] {
  return [
    client.on('link.state', link => takeLink(client, refs, link)),
    client.on('vehicle.list', list => takeList(client, refs, list)),
    client.on('vehicle.state', ({ system, state }) => {
      if (system === refs.selected.value) {
        refs.taken.state += 1
        refs.state.value = state
      }
    }),
    client.on('vehicle.message', m => {
      if (m.system === refs.selected.value) {
        refs.taken.messages += 1
        refs.messages.value = [...refs.messages.value.slice(1 - MESSAGES_SHOWN), m]
      }
    }),
  ]
}

/**
 * The store over a backend client: it asks for what is known now, then follows the events.
 *
 * @param client the backend client
 * @returns the store
 */
export function createVehicleStore(client: BackendClient): VehicleStore {
  const refs: Refs = {
    link: ref<LinkState>({ kind: 'disconnected' }),
    vehicles: shallowRef<readonly VehicleInfo[]>([]),
    selected: ref<number | null>(null),
    state: shallowRef(unknownVehicle()),
    messages: shallowRef<readonly VehicleMessage[]>([]),
    taken: { state: 0, messages: 0 },
  }
  const off = follow(client, refs)
  void catchUp(client, refs)
  const { link, vehicles, selected, state, messages } = refs

  return {
    link, vehicles, selected, state, messages,
    connect: target => client.request('link.connect', target),
    disconnect: () => client.request('link.disconnect'),
    ports: () => client.request('link.ports'),
    askAgain: () => client.request('link.telemetry'),
    find: () => client.request('link.find'),
    arm: () => client.request('vehicle.arm'),
    disarm: () => client.request('vehicle.disarm'),
    setMode: mode => client.request('vehicle.setMode', { mode }),
    act: action => client.request('vehicle.act', { action }),
    takeoff: altitude => client.request('vehicle.takeoff', { altitude }),
    testMotor: spin => client.request('motor.test', spin),
    stopMotor: () => client.request('motor.stop'),
    select: system => client.request('vehicle.select', { system }),
    dispose: () => off.forEach(f => f()),
  }
}

/** The vehicle store: what makes and provides it, what injects it, and its key. */
export const [provideVehicle, useVehicle, VEHICLE] = injectable('vehicle store', createVehicleStore)
