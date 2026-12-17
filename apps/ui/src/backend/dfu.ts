// The chip to which a firmware is written over DFU: an STM32 in the bootloader of its ROM, by WebUSB, which the main process lets
// the page have for that chip alone.
import { type DfuChip, type HexBlock, readDfu, readHex } from '@flight-deck/dfu'

/** An alternate of a USB interface: the DFU's memories. WebUSB on macOS names none (null). */
interface UsbAlternate { alternateSetting: number, interfaceName?: string | null | undefined }

/** A memory of a device: its interface, its alternate and what it calls it. */
interface Memory { number: number, alternate: number, layout: string }

/** What is used of a WebUSB device. */
export interface UsbDevice {
  /** The vendor's number. */
  vendorId: number
  /** The product's number. */
  productId: number
  /** What it has. */
  configuration: { interfaces: { interfaceNumber: number, alternates: UsbAlternate[] }[] } | null
  /** Opens it. */
  open(): Promise<void>
  /** Closes it. */
  close(): Promise<void>
  /** Chooses its configuration. */
  selectConfiguration(value: number): Promise<void>
  /** Takes an interface. */
  claimInterface(number: number): Promise<void>
  /** Chooses an alternate. */
  selectAlternateInterface(number: number, alternate: number): Promise<void>
  /** Sends a request. */
  controlTransferOut(setup: UsbSetup, data: Uint8Array): Promise<{ status?: string | undefined }>
  /** Sends a request that is answered. */
  controlTransferIn(setup: UsbSetup, length: number): Promise<{ data?: DataView | undefined, status?: string | undefined }>
}

/** A control transfer. */
interface UsbSetup {
  requestType: 'class' | 'standard'
  recipient: 'interface' | 'device'
  request: number
  value: number
  index: number
}

/** What is used of WebUSB. */
export interface Usb {
  /** The devices the page may have. */
  getDevices(): Promise<UsbDevice[]>
}

/** ST's bootloader. */
const [VENDOR, PRODUCT] = [0x0483, 0xDF11]

/** Where an STM32's flash is. */
const FLASH = 0x08000000

/** The chunk of a chip that does not say it. */
const CHUNK = 1024

/** The flash's name among the memories. */
const MEMORY = 'Internal Flash'

/**
 * The blocks of a firmware's file: Intel HEX, or bytes for the flash's beginning; throws when it is none.
 *
 * @param name the file's name
 * @param data what is in it
 * @returns the blocks
 */
export function dfuBlocks(name: string, data: Uint8Array): HexBlock[] {
  if (/\.dfu$/iu.test(name)) {
    return readDfu(data)
  }

  return /\.hex$/iu.test(name) ? readHex(new TextDecoder().decode(data)) : [{ at: FLASH, data }]
}

/**
 * The bytes a chip takes at once, as its descriptors say.
 *
 * @param bytes the descriptors
 * @returns how many
 */
export function chunkOf(bytes: Uint8Array): number {
  for (let at = 0; bytes[at]! > 0; at += bytes[at]!) {
    // The DFU's own.
    if (bytes[at + 1] === 0x21) {
      return bytes[at + 5]! + bytes[at + 6]! * 256
    }
  }

  return CHUNK
}

/** The language of the strings a device is asked for (English, United States). */
const ENGLISH = 0x0409

/**
 * Asks a device, and takes its answer.
 *
 * @param device the device, opened
 * @param setup what is asked
 * @param length how many bytes at most
 * @returns the answer; throws when there is none
 */
async function transferIn(device: UsbDevice, setup: UsbSetup, length: number): Promise<Uint8Array> {
  const { data, status } = await device.controlTransferIn(setup, length)
  if (status !== 'ok' || data === undefined) {
    throw new Error(`USB: ${status}`)
  }

  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
}

/**
 * One of a device's standard descriptors.
 *
 * @param device the device, opened
 * @param value its type and number
 * @param index its language, for a string
 * @param length how many bytes at most
 * @returns its bytes
 */
function descriptor(device: UsbDevice, value: number, index: number, length: number): Promise<Uint8Array> {
  return transferIn(device, { requestType: 'standard', recipient: 'device', request: 6, value, index }, length)
}

/**
 * A string of a device.
 *
 * @param device the device, opened
 * @param index its number; 0 for none
 * @returns the string; empty for none
 */
async function stringOf(device: UsbDevice, index: number): Promise<string> {
  if (index === 0) {
    return ''
  }
  const bytes = await descriptor(device, 0x0300 | index, ENGLISH, 255)

  return new TextDecoder('utf-16le').decode(bytes.subarray(2, bytes[0]))
}

/**
 * The memories of a device, named by its descriptors: what WebUSB does not name.
 *
 * @param device the device, opened
 * @returns the memories
 */
async function describedMemories(device: UsbDevice): Promise<Memory[]> {
  const bytes = await descriptor(device, 0x0200, 0, 512)
  const memories: Memory[] = []

  for (let at = 0; bytes[at]! > 0; at += bytes[at]!) {
    // An interface's, with its alternate and the number of its string.
    if (bytes[at + 1] === 4) {
      // eslint-disable-next-line no-await-in-loop -- one request after the other
      memories.push({ number: bytes[at + 2]!, alternate: bytes[at + 3]!, layout: await stringOf(device, bytes[at + 8]!) })
    }
  }

  return memories
}

/**
 * The memory of a device that is its flash.
 *
 * @param device the device, opened
 * @returns the interface, its alternate and what it calls it; undefined when there is none
 */
async function memoryOf(device: UsbDevice): Promise<Memory | undefined> {
  const named = (device.configuration?.interfaces ?? [])
    .flatMap(({ interfaceNumber, alternates }) => alternates.map(({ alternateSetting, interfaceName }) => (
      { number: interfaceNumber, alternate: alternateSetting, layout: interfaceName ?? '' }
    )))
  const memories = named.some(memory => memory.layout !== '') ? named : await describedMemories(device)

  return memories.find(memory => memory.layout.includes(MEMORY))
}

/**
 * The chip a device is.
 *
 * @param device the device, opened, its interface taken
 * @param index the interface's number
 * @param layout what it calls its flash
 * @returns the chip
 */
async function chipOf(device: UsbDevice, index: number, layout: string): Promise<DfuChip> {
  const setup = { requestType: 'class', recipient: 'interface', index } as const

  return {
    // (the descriptors of its configuration)
    layout, chunk: chunkOf(await descriptor(device, 0x0200, 0, 512)),
    wire: {
      ask: (request, value, length) => transferIn(device, { ...setup, request, value }, length),
      send: async (request, value, data) => {
        const { status } = await device.controlTransferOut({ ...setup, request, value }, data)
        if (status !== 'ok') {
          throw new Error(`USB: ${status}`)
        }
      },
    },
  }
}

/**
 * Does something with the flash of a device.
 *
 * @param device the device, opened
 * @param work what
 * @returns false when it has none
 */
async function withMemory(device: UsbDevice, work: (chip: DfuChip) => Promise<void>): Promise<boolean> {
  const memory = await memoryOf(device)
  if (memory === undefined) {
    return false
  }
  await device.claimInterface(memory.number)
  await device.selectAlternateInterface(memory.number, memory.alternate)
  await work(await chipOf(device, memory.number, memory.layout))

  return true
}

/**
 * Closes a device, which may be gone already: it starts what was written.
 *
 * @param device the device
 */
async function closed(device: UsbDevice): Promise<void> {
  try {
    await device.close()
  } catch {
    // It is gone.
  }
}

/**
 * Does something with the chip that is plugged in in its DFU mode.
 *
 * @param usb WebUSB
 * @param work what
 * @returns false when there is no such chip
 */
export async function withDfu(usb: Usb, work: (chip: DfuChip) => Promise<void>): Promise<boolean> {
  const device = (await usb.getDevices()).find(d => d.vendorId === VENDOR && d.productId === PRODUCT)
  if (device === undefined) {
    return false
  }
  await device.open()

  try {
    await device.selectConfiguration(1)

    return await withMemory(device, work)
  } finally {
    await closed(device)
  }
}
