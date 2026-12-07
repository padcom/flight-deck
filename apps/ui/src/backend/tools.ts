// Setup's tools as the UI has them: the serial ports there are, and each tool's store.
import type { SerialPortInfo } from '@flight-deck/contract'
import { type InjectionKey, type ShallowRef, inject, shallowRef } from 'vue'
import { type CanStore, createCanStore } from './can'
import { type DeviceStores, createDeviceStores } from './devices'
import { type FtpStore, createFtpStore } from './ftp'
import { type GroundStore, createGroundStore } from './ground'
import { type JoystickStore, createJoystickStore } from './joystick'
import { type LinkToolStore, createLinkToolStore } from './linkTools'
import { type LogStore, createLogStore } from './logs'
import { type ReplayStore, createReplayStore } from './replay'
import { type SikStore, createSikStore } from './sik'
import {
  type BluetoothStore, type CompassMotStore, type EspStore, type RtkStore, type TerminalStore, type ToolClient, type TrackerStore,
  createBluetoothStore, createCompassMotStore, createEspStore, createRtkStore, createTerminalStore, createTrackerStore,
} from './toolStores'

/** The tools. */
export interface ToolsStore extends DeviceStores {
  /** The tools of the link. */
  link: LinkToolStore
  /** The ground under missions. */
  ground: GroundStore
  /** The recordings of links. */
  replay: ReplayStore
  /** The logs. */
  logs: LogStore
  /** The vehicle's files. */
  ftp: FtpStore
  /** The DroneCAN nodes. */
  can: CanStore
  /** The computer's serial ports, as they were listed last. */
  ports: ShallowRef<readonly SerialPortInfo[]>
  /** Lists the ports. */
  list(): Promise<void>
  /** The SiK radios. */
  sik: SikStore
  /** The RTK corrections. */
  rtk: RtkStore
  /** The compass/motor calibration. */
  mot: CompassMotStore
  /** The terminal. */
  terminal: TerminalStore
  /** The Bluetooth module. */
  bluetooth: BluetoothStore
  /** The joystick. */
  joystick: JoystickStore
  /** The antenna tracker. */
  tracker: TrackerStore
  /** The WiFi bridge. */
  esp: EspStore
  /** Stops following the backend. */
  dispose(): void
}

/**
 * The store over a backend client.
 *
 * @param client the backend client
 * @returns the store
 */
export function createToolsStore(client: ToolClient): ToolsStore {
  const ports = shallowRef<readonly SerialPortInfo[]>([])
  const offs: (() => void)[] = []

  return {
    ports,
    list: async () => {
      ports.value = await client.request('link.ports')
    },
    sik: createSikStore(client, shallowRef({ path: '', baud: 57_600 })),
    rtk: createRtkStore(client, offs),
    mot: createCompassMotStore(client, offs),
    terminal: createTerminalStore(client, offs),
    bluetooth: createBluetoothStore(client),
    joystick: createJoystickStore(client, offs),
    tracker: createTrackerStore(client, offs),
    esp: createEspStore(client),
    ...createDeviceStores(client, offs),
    ftp: createFtpStore(client, offs),
    logs: createLogStore(client, offs),
    link: createLinkToolStore(client, offs),
    ground: createGroundStore(client),
    replay: createReplayStore(client, offs),
    can: createCanStore(client, offs),
    dispose: () => offs.forEach(off => off()),
  }
}

/** Where the store is provided. */
export const TOOLS: InjectionKey<ToolsStore> = Symbol('tools')

/**
 * The tools the app provided.
 *
 * @returns the store
 */
export function useTools(): ToolsStore {
  const store = inject(TOOLS)
  if (store === undefined) {
    throw new Error('No tools were provided')
  }

  return store
}
