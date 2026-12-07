// A serial port as a byte stream (the `serialport` package, with its native binding): a flight controller on USB, or a
// telemetry radio (SiK, RFD900) on a USB serial adapter. And the list of the computer's serial ports, as the connect
// dialog offers them.
import { SerialPort } from 'serialport'
import { type ByteStream, Channel } from '@flight-deck/mavlink'

/** A serial port the computer has. */
export interface SerialPortInfo {
  /** Where it is opened (`/dev/cu.usbmodem1101`, `/dev/ttyACM0`, `COM3`). */
  path: string
  /** Who made the device, as it says. */
  manufacturer?: string
  /** The USB vendor id (hexadecimal, as the system gives it). */
  vendorId?: string
  /** The USB product id. */
  productId?: string
  /** The device's serial number. */
  serialNumber?: string
}

/** The part of `serialport`'s SerialPort the stream uses. */
export interface SerialPortLike {
  /** Whether it is open. */
  readonly isOpen: boolean
  /** Opens it. */
  open(callback: (error: Error | null) => void): void
  /** Sets its lines. */
  set(lines: SerialLines, callback: (error: Error | null) => void): void
  /** Writes bytes (the callback once they are handed to the system). */
  write(data: Uint8Array, callback: (error: Error | null | undefined) => void): boolean
  /** Closes it. */
  close(callback?: (error: Error | null) => void): void
  /** Bytes read. */
  on(event: 'data', listener: (data: Buffer) => void): this
  /** The port closed (also when the device is unplugged). */
  on(event: 'close', listener: () => void): this
  /** The port failed. */
  on(event: 'error', listener: (error: Error) => void): this
}

/** A serial port's lines: whether this computer says it is ready (DTR), and asks to send (RTS). */
export interface SerialLines {
  /** Ready. */
  dtr: boolean
  /** Asks to send. */
  rts: boolean
}

/** How a port is made: `serialport`'s SerialPort, or a test's SerialPortMock. */
export type SerialPortClass = new (options: { path: string, baudRate: number, autoOpen: false }) => SerialPortLike

/** A raw port, as the binding lists it. */
interface RawPortInfo {
  path: string
  manufacturer?: string | undefined
  vendorId?: string | undefined
  productId?: string | undefined
  serialNumber?: string | undefined
}

/** An open serial port as a `ByteStream`. */
export class SerialStream implements ByteStream {
  private readonly inbox = new Channel<Uint8Array>()
  private error: Error | null = null

  /**
   * A stream over an open port.
   *
   * @param port the port (see `openSerial`)
   */
  constructor(readonly port: SerialPortLike) {
    port.on('data', data => {
      this.inbox.send(new Uint8Array(data))
    })
    port.on('close', () => this.inbox.close())
    port.on('error', error => {
      this.error = error
      this.inbox.close()
    })
  }

  /**
   * The next bytes. Throws what the port failed with, once what came before is read.
   *
   * @returns the bytes, or null once the port is closed
   */
  async read(): Promise<Uint8Array | null> {
    const chunk = await this.inbox.receive()
    if (chunk === null && this.error !== null) {
      throw this.error
    }

    return chunk
  }

  /**
   * Writes all of `bytes`.
   *
   * @param bytes the bytes
   */
  async write(bytes: Uint8Array): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.port.write(bytes, error => (error ? reject(error) : resolve()))
    })
  }

  /** Closes the port: reads end. */
  close(): void {
    this.inbox.close()

    if (this.port.isOpen) {
      this.port.close(() => undefined)
    }
  }
}

/**
 * Opens a serial port at a baud rate.
 *
 * @param path where it is (`/dev/cu.usbmodem1101`, `COM3`)
 * @param baudRate its speed (115200 for USB; 57600 for SiK radios)
 * @param Port how a port is made (tests give SerialPortMock)
 * @param lines how its lines are set (none: as the system has them)
 * @returns the stream, once the port is open
 */
export async function openSerial(
  path: string, baudRate: number, Port: SerialPortClass = SerialPort, lines?: SerialLines,
): Promise<SerialStream> {
  const port = new Port({ path, baudRate, autoOpen: false })
  await new Promise<void>((resolve, reject) => {
    port.open(error => (error ? reject(error) : resolve()))
  })

  if (lines !== undefined) {
    // (a port without such lines works all the same)
    await new Promise<void>(resolve => {
      port.set(lines, () => resolve())
    })
  }

  return new SerialStream(port)
}

/**
 * The path a port is best opened at: on macOS the call-up device (`/dev/cu.*`), which opens at once, rather than the
 * dial-in one (`/dev/tty.*`) the system lists, which waits for a carrier a flight controller never raises.
 *
 * @param path the listed path
 * @param platform the operating system (Node's `process.platform`)
 * @returns the path to open
 */
export function preferredPath(path: string, platform: string): string {
  return platform === 'darwin' ? path.replace(/^\/dev\/tty\./u, '/dev/cu.') : path
}

/**
 * A listed port as the contract has it: no empty fields.
 *
 * @param raw the port as the binding lists it
 * @param platform the operating system
 * @returns the port
 */
function infoOf(raw: RawPortInfo, platform: string): SerialPortInfo {
  const fields = Object.entries({
    manufacturer: raw.manufacturer, vendorId: raw.vendorId, productId: raw.productId, serialNumber: raw.serialNumber,
  }).filter(([, value]) => value !== undefined && value !== '')

  return { path: preferredPath(raw.path, platform), ...Object.fromEntries(fields) }
}

/**
 * The computer's serial ports, USB devices first (a flight controller or a radio is one), then by path.
 *
 * @param list how the ports are listed (default: `serialport`'s binding)
 * @param platform the operating system (default: this one)
 * @returns the ports
 */
export async function listPorts(
  list: () => Promise<RawPortInfo[]> = () => SerialPort.list(),
  platform: string = process.platform,
): Promise<SerialPortInfo[]> {
  const ports = (await list()).map(raw => infoOf(raw, platform))
  const usb = (port: SerialPortInfo): number => (port.vendorId === undefined ? 1 : 0)

  return ports.sort((a, b) => usb(a) - usb(b) || a.path.localeCompare(b.path))
}
