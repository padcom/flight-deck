// Setup's tools as the UI has them: the serial ports there are, and each tool's store.
import { injectable } from '../injectable'
import type { SerialPortInfo } from '@flight-deck/contract'
import { type ShallowRef, shallowRef } from 'vue'
import { type AroundStore, createAroundStore } from './around'
import { type BleStore, createBleStore } from './ble'
import { type CanStore, createCanStore } from './can'
import { type DefinitionStore, createDefinitionStore } from './definitions'
import { type DeviceStores, createDeviceStores } from './devices'
import { type FtpStore, createFtpStore } from './ftp'
import { type GroundStore, createGroundStore } from './ground'
import { type LinkToolStore, createLinkToolStore } from './linkTools'
import { type LogStore, createLogStore } from './logs'
import { type OsdStore, createOsdStore } from './osd'
import { type PictureStore, createPictureStore } from './pictures'
import { type RehearsalStore, createRehearsalStore } from './rehearsal'
import { type RemoteIdStore, createRemoteIdStore } from './remoteId'
import { type ReplayStore, createReplayStore } from './replay'
import { type SikStore, createSikStore } from './sik'
import {
  type BluetoothStore, type CompassMotStore, type EspStore, type RtkStore, type TerminalStore, type ToolClient, type TrackerStore,
  createBluetoothStore, createCompassMotStore, createEspStore, createRtkStore, createTerminalStore, createTrackerStore,
} from './toolStores'

/** The tools. */
export interface ToolsStore extends DeviceStores {
  /** The parameter definitions kept on this computer. */
  definitions: DefinitionStore
  /** The tools of the link. */
  link: LinkToolStore
  /** What is around the vehicle, and where this computer is. */
  around: AroundStore
  /** Links over Bluetooth LE. */
  ble: BleStore
  /** The ground under missions. */
  ground: GroundStore
  /** The rehearsal of a mission. */
  rehearsal: RehearsalStore
  /** The recordings of links. */
  replay: ReplayStore
  /** The logs. */
  logs: LogStore
  /** The pictures a flight took. */
  pictures: PictureStore
  /** The vehicle's files. */
  ftp: FtpStore
  /** The vehicle's Remote ID. */
  remoteId: RemoteIdStore
  /** The DroneCAN nodes. */
  can: CanStore
  /** The computer's serial ports, as they were listed last. */
  ports: ShallowRef<readonly SerialPortInfo[]>
  /** Lists the ports. */
  list(): Promise<void>
  /** The SiK radios. */
  sik: SikStore
  /** The OSD's screens of parameters. */
  osd: OsdStore
  /** The RTK corrections. */
  rtk: RtkStore
  /** The compass/motor calibration. */
  mot: CompassMotStore
  /** The terminal. */
  terminal: TerminalStore
  /** The Bluetooth module. */
  bluetooth: BluetoothStore
  /** The antenna tracker. */
  tracker: TrackerStore
  /** The WiFi bridge. */
  esp: EspStore
  /** Stops following the backend. */
  dispose(): void
}

/**
 * Lists the serial ports.
 *
 * @param ports takes them
 * @param client the backend client
 */
async function listInto(ports: ToolsStore['ports'], client: ToolClient): Promise<void> {
  ports.value = await client.request('link.ports')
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
  const logs = createLogStore(client, offs)
  const ground = createGroundStore(client)

  return {
    ports, list: () => listInto(ports, client),
    sik: createSikStore(client, shallowRef({ path: '', baud: 57_600 }), offs),
    osd: createOsdStore(client),
    rtk: createRtkStore(client, offs),
    mot: createCompassMotStore(client, offs),
    terminal: createTerminalStore(client, offs),
    bluetooth: createBluetoothStore(client),
    tracker: createTrackerStore(client, offs),
    esp: createEspStore(client),
    ...createDeviceStores(client, offs),
    ftp: createFtpStore(client, offs),
    logs,
    pictures: createPictureStore(client, logs.log),
    link: createLinkToolStore(client, offs),
    around: createAroundStore(client, offs),
    ble: createBleStore(client, offs),
    ground,
    definitions: createDefinitionStore(client),
    rehearsal: createRehearsalStore(client, ground.heights, offs),
    replay: createReplayStore(client, offs),
    can: createCanStore(client, offs),
    remoteId: createRemoteIdStore(client, offs),
    dispose: () => offs.forEach(off => off()),
  }
}

/** The tools: what makes and provides it, what injects it, and its key. */
export const [provideTools, useTools, TOOLS] = injectable('tools', createToolsStore)
