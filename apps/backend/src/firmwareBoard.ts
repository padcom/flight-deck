// Finding the board a firmware is written to: its bootloader, at the port it is expected at or at any that appears.
import type { SerialPortInfo } from '@flight-deck/contract'
import { type BootBoard, Bootloader } from '@flight-deck/firmware'
import { type ByteStream, delay } from '@flight-deck/mavlink'

/** How long the flasher waits. */
export interface FirmwareWaits {
  /** For the board's bootloader (ms). */
  boardMs: number
  /** Between two looks at the ports (ms). */
  everyMs: number
}

/** The computer's serial ports. */
export interface FirmwarePorts {
  /** Lists them. */
  ports: () => Promise<SerialPortInfo[]>
  /** Opens one. */
  open: (path: string) => Promise<ByteStream>
}

/** A board in its bootloader. */
export interface FoundBoard {
  /** The bootloader. */
  boot: Bootloader
  /** What it says it is. */
  board: BootBoard
}

/** The longest waits. */
const WAITS: FirmwareWaits = { boardMs: 60_000, everyMs: 250 }

/** How long a bootloader may take to answer (ms). */
const SYNC_MS = 500

/** The makers of USB serial adapters (FTDI, Silicon Labs, WCH, Prolific): a telemetry radio, never a flight controller. */
const ADAPTERS = new Set(['0403', '10c4', '1a86', '067b'])

/**
 * Whether a port is a USB serial adapter's.
 *
 * @param port the port
 * @returns true when it is
 */
export function isAdapter(port: SerialPortInfo | undefined): boolean {
  return ADAPTERS.has(port?.vendorId?.toLowerCase() ?? '')
}

/**
 * Asks at a port for a bootloader.
 *
 * @param open opens the port
 * @param path the port
 * @returns the board, or null when there's none
 */
async function asked(open: FirmwarePorts['open'], path: string): Promise<FoundBoard | null> {
  let boot: Bootloader | null = null

  try {
    boot = new Bootloader(await open(path))
    await boot.sync(SYNC_MS)

    return { boot, board: await boot.identify() }
  } catch {
    boot?.close()

    return null
  }
}

/** A search for a board in its bootloader. */
export class BoardSearch {
  private readonly waits: FirmwareWaits
  /** The ports there were at the start and at every look since: a port that went and came back is new. */
  private known = new Set<string>()

  /**
   * A search.
   *
   * @param ports the computer's ports
   * @param path the port the board is expected at, or null for any that appears
   * @param waits how long it waits
   */
  constructor(private readonly ports: FirmwarePorts, private readonly path: string | null, waits: FirmwareWaits = WAITS) {
    this.waits = waits
  }

  /**
   * Searches.
   *
   * @param signal stops it
   * @returns the board, or null when none came in time
   */
  async run(signal: AbortSignal): Promise<FoundBoard | null> {
    const until = Date.now() + this.waits.boardMs
    this.known = new Set((await this.ports.ports()).map(p => p.path))

    /* eslint-disable no-await-in-loop -- one look after the other */
    while (Date.now() < until) {
      const found = await this.look(signal)
      if (found !== null) {
        return found
      }
      await delay(this.waits.everyMs, signal)
    }
    /* eslint-enable no-await-in-loop */

    return null
  }

  /**
   * Looks once at every port the board may be at.
   *
   * @param signal stops it
   * @returns the board, or null
   */
  private async look(signal: AbortSignal): Promise<FoundBoard | null> {
    for (const path of await this.candidates()) {
      signal.throwIfAborted()
      // eslint-disable-next-line no-await-in-loop -- one port after the other
      const found = await asked(this.ports.open, path)
      if (found !== null) {
        return found
      }
    }

    return null
  }

  /**
   * The ports the board may be at now.
   *
   * @returns their paths
   */
  private async candidates(): Promise<string[]> {
    const ports = await this.ports.ports()
    this.known = new Set(ports.map(p => p.path).filter(p => this.known.has(p)))

    return ports.filter(p => !isAdapter(p)).map(p => p.path).filter(p => p === this.path || !this.known.has(p))
  }
}
