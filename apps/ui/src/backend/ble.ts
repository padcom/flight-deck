// Links over Bluetooth LE: the page connects to the device (Web Bluetooth; the desktop shell has the user choose one), and the
// device's bytes go to the backend and come from it. The device is a serial port in the air: Nordic's UART service, as Mission
// Planner has it.
import { type ShallowRef, shallowRef } from 'vue'
import type { ToolClient } from './toolStores'

/** A device that was found. */
export interface FoundDevice {
  /** Its id. */
  id: string
  /** Its name. */
  name: string
}

/** The shell's choice of a device. */
export interface ShellBluetooth {
  /** Chooses a device ('' for none). */
  choose(id: string): void
  /** Hears which there are. */
  onDevices(listener: (devices: FoundDevice[]) => void): void
}

declare global {
  interface Window {
    /** The shell's choice of a Bluetooth device. */
    flightDeckBluetooth?: ShellBluetooth
  }
}

/** Something the device has to read or write. */
interface Characteristic extends EventTarget {
  /** What it sent last. */
  value?: DataView | undefined
  /** Hears what it sends. */
  startNotifications(): Promise<unknown>
  /** Writes to it. */
  writeValueWithoutResponse(data: Uint8Array): Promise<void>
}

/** What is used of a Web Bluetooth device. */
export interface BleDevice extends EventTarget {
  /** Its name. */
  name?: string | undefined
  /** Its connection. */
  gatt?: {
    /** Connects. */
    connect(): Promise<{
      getPrimaryService(id: string): Promise<{ getCharacteristic(id: string): Promise<Characteristic> }>
    }>
    /** Disconnects. */
    disconnect(): void
  }
}

/** What is used of Web Bluetooth. */
export interface WebBluetooth {
  /** Asks for a device. */
  requestDevice(options: { acceptAllDevices: true, optionalServices: string[] }): Promise<BleDevice>
}

/** What the store is made with. */
export interface BleParts {
  /** Web Bluetooth, where there is one. */
  bluetooth?: WebBluetooth | undefined
  /** The shell's choice of a device. */
  shell?: ShellBluetooth | undefined
}

/** Bluetooth LE. */
export interface BleStore {
  /** The devices to choose from; null while none is chosen. */
  choosing: ShallowRef<readonly FoundDevice[] | null>
  /** Chooses one ('' for none). */
  choose(id: string): void
  /** Has the user choose a device, and connects to it; null when they choose none. */
  open(): Promise<{ name: string, id: number } | null>
}

/** The serial port in the air: the service, what it hears, and what it sends. */
const [SERVICE, TO_DEVICE, FROM_DEVICE] = [1, 2, 3].map(number => `6e40000${number}-b5a3-f393-e0a9-e50e24dcca9e`) as
  [string, string, string]

/** The most bytes every device takes at once, and the most pieces that wait for it. */
const [PIECE, WAITING] = [20, 500]

/** A device that is connected. */
class Connection {
  private waiting: Uint8Array[] = []
  private writing = false

  /**
   * A device.
   *
   * @param id the connection's number
   * @param device the device
   * @param out what it hears
   */
  constructor(readonly id: number, readonly device: BleDevice, private readonly out: Characteristic) {}

  /**
   * Writes to it. What a device that is too slow hasn't taken is dropped, as a radio would.
   *
   * @param data the bytes
   */
  async write(data: Uint8Array): Promise<void> {
    const pieces = Array.from({ length: Math.ceil(data.length / PIECE) }, (_, i) => data.slice(i * PIECE, (i + 1) * PIECE))
    this.waiting = this.waiting.length > WAITING ? pieces : [...this.waiting, ...pieces]

    if (this.writing) {
      return
    }
    this.writing = true
    await this.drain()
    this.writing = false
  }

  /** Writes what waits. */
  private async drain(): Promise<void> {
    for (let piece = this.waiting.shift(); piece !== undefined; piece = this.waiting.shift()) {
      // eslint-disable-next-line no-await-in-loop -- one piece after the other
      const [result] = await Promise.allSettled([this.out.writeValueWithoutResponse(piece)])
      if (result.status === 'rejected') {
        this.waiting = []
      }
    }
  }
}

/**
 * Connects to a device.
 *
 * @param client the backend client
 * @param device the device
 * @param id the connection's number
 * @returns the connection
 */
async function connectTo(client: ToolClient, device: BleDevice, id: number): Promise<Connection> {
  const gatt = await device.gatt!.connect()
  const service = await gatt.getPrimaryService(SERVICE)
  const [out, from] = [await service.getCharacteristic(TO_DEVICE), await service.getCharacteristic(FROM_DEVICE)]
  from.addEventListener('characteristicvaluechanged', () => {
    const { buffer, byteOffset, byteLength } = from.value!
    void client.request('ble.heard', { id, data: new Uint8Array(buffer, byteOffset, byteLength).slice() })
  })
  device.addEventListener('gattserverdisconnected', () => void client.request('ble.ended', { id }), { once: true })
  await from.startNotifications()

  return new Connection(id, device, out)
}

/**
 * Connects to a device, or leaves it.
 *
 * @param client the backend client
 * @param device the device
 * @param id the connection's number
 * @returns the connection
 */
async function connected(client: ToolClient, device: BleDevice, id: number): Promise<Connection> {
  try {
    return await connectTo(client, device, id)
  } catch (error) {
    device.gatt?.disconnect()
    throw error
  }
}

/**
 * Whether Web Bluetooth says that the user cancelled (that there is no Bluetooth has the same name).
 *
 * @param error what it says
 * @returns true when it does
 */
function isCancel(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'NotFoundError' && /cancel/iu.test(error.message)
}

/**
 * The device the user chooses.
 *
 * @param bluetooth Web Bluetooth
 * @returns the device; null when they choose none
 */
async function askFor(bluetooth: WebBluetooth | undefined): Promise<BleDevice | null> {
  if (bluetooth === undefined) {
    throw new Error('There is no Bluetooth')
  }

  try {
    return await bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: [SERVICE] })
  } catch (error) {
    if (isCancel(error)) {
      return null
    }
    throw error
  }
}

/**
 * The device the user chooses, while the devices are shown.
 *
 * @param bluetooth Web Bluetooth
 * @param choosing the devices
 * @returns the device; null when they choose none
 */
async function chosen(bluetooth: WebBluetooth | undefined, choosing: BleStore['choosing']): Promise<BleDevice | null> {
  choosing.value = []

  try {
    return await askFor(bluetooth)
  } finally {
    choosing.value = null
  }
}

/**
 * The page's Bluetooth.
 *
 * @returns it
 */
function pageBluetooth(): BleParts {
  return {
    bluetooth: (navigator as Navigator & { bluetooth?: WebBluetooth }).bluetooth, shell: window.flightDeckBluetooth,
  }
}

/**
 * The store.
 *
 * @param client the backend client
 * @param offs what stops following the backend
 * @param parts what it is made with
 * @returns the store
 */
export function createBleStore(client: ToolClient, offs: (() => void)[], parts: BleParts = pageBluetooth()): BleStore {
  const choosing: BleStore['choosing'] = shallowRef(null)
  const now: { last: number, connection: Connection | null } = { last: 0, connection: null }
  parts.shell?.onDevices(devices => {
    choosing.value = choosing.value === null ? null : devices
  })
  offs.push(
    client.on('ble.write', ({ id, data }) => void (now.connection?.id === id ? now.connection.write(data) : undefined)),
    client.on('ble.close', ({ id }) => (now.connection?.id === id ? now.connection.device.gatt?.disconnect() : undefined)),
  )

  return {
    choosing,
    choose: id => parts.shell?.choose(id),
    open: async () => {
      const device = await chosen(parts.bluetooth, choosing)
      if (device === null) {
        return null
      }
      const id = now.last + 1
      Object.assign(now, { last: id, connection: await connected(client, device, id) })

      return { id, name: device.name ?? 'Bluetooth' }
    },
  }
}
