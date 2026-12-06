// The vehicle as the UI sees it: the link, the vehicle's state and its messages, kept up to date by the backend's events
// (the reactive path), and the requests that act on it. Screens read these refs; commands call the actions.
import type {
  ControlOutcome, LinkState, LinkTarget, SerialPortInfo, VehicleMessage, VehicleState,
} from '@flight-deck/contract'
import { type InjectionKey, type Ref, type ShallowRef, inject, ref, shallowRef } from 'vue'
import type { BackendClient } from './client'

/** How many messages the UI keeps. */
export const MESSAGES_SHOWN = 500

/** The vehicle, for the screens and the commands. */
export interface VehicleStore {
  /** The link. */
  link: Ref<LinkState>
  /** What is known of the vehicle (replaced whole on each update). */
  state: ShallowRef<VehicleState>
  /** Its messages, oldest first. */
  messages: ShallowRef<readonly VehicleMessage[]>
  /** Connects to a target. */
  connect(target: LinkTarget): Promise<LinkState>
  /** Drops the link. */
  disconnect(): Promise<LinkState>
  /** The serial ports of the computer the backend runs on. */
  ports(): Promise<SerialPortInfo[]>
  /** Arms the motors. */
  arm(): Promise<ControlOutcome>
  /** Disarms the motors. */
  disarm(): Promise<ControlOutcome>
  /** Changes the flight mode. */
  setMode(mode: number): Promise<ControlOutcome>
  /** Takes off to an altitude above home (m). */
  takeoff(altitude: number): Promise<ControlOutcome>
  /** Stops following the backend. */
  dispose(): void
}

/**
 * The state before anything is known.
 *
 * @returns it
 */
export function unknownVehicle(): VehicleState {
  return { heartbeat: null, attitude: null, position: null, hud: null, battery: null, gps: null, home: null, rc: null }
}

/**
 * Fills the refs with what the backend knows now (it may know more than the events said: the UI may start late).
 *
 * @param client the backend client
 * @param refs the store's refs
 * @param refs.link the link
 * @param refs.state the vehicle's state
 * @param refs.messages its messages
 */
async function catchUp(client: BackendClient, refs: Pick<VehicleStore, 'link' | 'state' | 'messages'>): Promise<void> {
  const [link, state, messages] = await Promise.all([
    client.request('link.state'), client.request('vehicle.state'), client.request('vehicle.messages'),
  ])
  refs.link.value = link
  refs.state.value = state
  refs.messages.value = messages
}

/**
 * The store over a backend client: it asks for what is known now, then follows the events.
 *
 * @param client the backend client
 * @returns the store
 */
export function createVehicleStore(client: BackendClient): VehicleStore {
  const link = ref<LinkState>({ kind: 'disconnected' })
  const state = shallowRef(unknownVehicle())
  const messages = shallowRef<readonly VehicleMessage[]>([])
  const off = [
    client.on('link.state', s => {
      link.value = s
    }),
    client.on('vehicle.state', s => {
      state.value = s
    }),
    client.on('vehicle.message', m => {
      messages.value = [...messages.value.slice(1 - MESSAGES_SHOWN), m]
    }),
  ]
  void catchUp(client, { link, state, messages })

  return {
    link, state, messages,
    connect: target => client.request('link.connect', target),
    disconnect: () => client.request('link.disconnect'),
    ports: () => client.request('link.ports'),
    arm: () => client.request('vehicle.arm'),
    disarm: () => client.request('vehicle.disarm'),
    setMode: mode => client.request('vehicle.setMode', { mode }),
    takeoff: altitude => client.request('vehicle.takeoff', { altitude }),
    dispose: () => off.forEach(f => f()),
  }
}

/** Where the store is provided. */
export const VEHICLE: InjectionKey<VehicleStore> = Symbol('vehicle')

/**
 * The vehicle store the app provided.
 *
 * @returns the store
 */
export function useVehicle(): VehicleStore {
  const store = inject(VEHICLE)
  if (store === undefined) {
    throw new Error('No vehicle store was provided')
  }

  return store
}
