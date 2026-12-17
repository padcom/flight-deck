// Finding the board a firmware is written to: its bootloader, at the port it is expected at or at any that appears. Without
// either, a board plugged in already that runs ArduPilot is asked to restart in its bootloader, as ArduPilot's uploader asks,
// and asked again each time it is back in its firmware without its bootloader having answered.
import type { SerialPortInfo } from '@flight-deck/contract'
import { type BootBoard, BootError, Bootloader } from '@flight-deck/firmware'
import {
  type ByteStream, CommandLong, MavCmd, type MavLinkProtocol, MavLinkProtocolV1, MavLinkProtocolV2, delay,
} from '@flight-deck/mavlink'

/** How long the flasher waits. */
export interface FirmwareWaits {
  /** For the board's bootloader (ms). */
  boardMs: number
  /** Between two looks at the ports (ms). */
  everyMs: number
  /** For a bootloader to answer (ms); 1000 when not said. */
  syncMs?: number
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

/** How long a bootloader may take to answer (ms), when not said: long enough to hear a running firmware's MAVLink too. */
const SYNC_MS = 1000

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
 * Whether a port may be a flight controller's that was plugged in already: a USB device, and no serial adapter's.
 *
 * @param port the port
 * @returns true when it may
 */
function mayBeBoard(port: SerialPortInfo): boolean {
  return port.vendorId !== undefined && !isAdapter(port)
}

/** Something told to what talks at a port. */
type Tell = (stream: ByteStream) => Promise<void>

/**
 * Asks every vehicle that hears it to restart in its bootloader, in MAVLink 1 and 2 (ArduPilot refuses while armed).
 *
 * @param stream where it is asked
 */
async function sendToBootloader(stream: ByteStream): Promise<void> {
  const reboot = Object.assign(new CommandLong(), { command: MavCmd.PREFLIGHT_REBOOT_SHUTDOWN, param1: 3 })
  const protocols: MavLinkProtocol[] = [new MavLinkProtocolV1(), new MavLinkProtocolV2()]

  for (const protocol of protocols) {
    // eslint-disable-next-line no-await-in-loop -- one frame after the other
    await stream.write(protocol.serialize(reboot, 0))
  }
}

/**
 * Closes a port at which no bootloader answered; what talks there instead (a running ArduPilot's MAVLink) is first told
 * something. Nothing is told to a port that stayed silent: a bootloader that has not answered yet takes MAVLink for commands.
 *
 * @param stream the port
 * @param error why it was no bootloader
 * @param tell what is told
 */
async function left(stream: ByteStream, error: unknown, tell: Tell | undefined): Promise<void> {
  if (tell !== undefined && error instanceof BootError && error.fault === 'garbled') {
    await tell(stream).catch(() => undefined)
  }
  stream.close()
}

/**
 * Asks at a port for a bootloader.
 *
 * @param open opens the port
 * @param path the port
 * @param syncMs how long it may take to answer
 * @param unanswered what is told to what talks at the port when it is no bootloader, before the port is closed
 * @returns the board, or null when there's none
 */
async function asked(open: FirmwarePorts['open'], path: string, syncMs: number, unanswered?: Tell): Promise<FoundBoard | null> {
  let stream: ByteStream | null = null

  try {
    stream = await open(path)
    const boot = new Bootloader(stream)
    await boot.sync(syncMs)

    return { boot, board: await boot.identify() }
  } catch (error) {
    if (stream !== null) {
      await left(stream, error, unanswered)
    }

    return null
  }
}

/** A search for a board in its bootloader. */
export class BoardSearch {
  private readonly waits: FirmwareWaits
  /** The ports there were at the start and at every look since: a port that went and came back is new. */
  private known = new Set<string>()
  /** The ports of boards plugged in already, asked to restart in their bootloader: they are looked at and asked again. */
  private readonly woken = new Set<string>()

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
    const present = await this.ports.ports()
    this.known = new Set(present.map(p => p.path))
    const awake = this.path === null ? await this.wake(present, signal) : null

    return awake ?? this.waited(signal)
  }

  /**
   * Looks at the ports until the board is found, or the wait is over.
   *
   * @param signal stops it
   * @returns the board, or null when none came in time
   */
  private async waited(signal: AbortSignal): Promise<FoundBoard | null> {
    const until = Date.now() + this.waits.boardMs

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
   * Asks at the ports of the boards that may be plugged in already: one in its bootloader is found, one that runs ArduPilot is
   * asked to restart in it.
   *
   * @param present the ports there are
   * @param signal stops it
   * @returns a board in its bootloader, or null
   */
  private async wake(present: readonly SerialPortInfo[], signal: AbortSignal): Promise<FoundBoard | null> {
    for (const { path } of present.filter(mayBeBoard)) {
      signal.throwIfAborted()
      this.woken.add(path)
      // eslint-disable-next-line no-await-in-loop -- one port after the other
      const found = await this.ask(path)
      if (found !== null) {
        return found
      }
    }

    return null
  }

  /**
   * Looks once at every port the board may be at. The board's own port, when it does not answer, is asked again to restart in
   * the bootloader: some bootloaders answer on USB in some starts only, and go back to the firmware after a few seconds.
   *
   * @param signal stops it
   * @returns the board, or null
   */
  private async look(signal: AbortSignal): Promise<FoundBoard | null> {
    for (const path of await this.candidates()) {
      signal.throwIfAborted()
      // eslint-disable-next-line no-await-in-loop -- one port after the other
      const found = await this.ask(path)
      if (found !== null) {
        return found
      }
    }

    return null
  }

  /**
   * Asks at a port for a bootloader; a running ArduPilot at the board's own port is asked to restart in it.
   *
   * @param path the port
   * @returns the board, or null
   */
  private ask(path: string): Promise<FoundBoard | null> {
    const own = path === this.path || this.woken.has(path)

    return asked(this.ports.open, path, this.waits.syncMs ?? SYNC_MS, own ? sendToBootloader : undefined)
  }

  /**
   * The ports the board may be at now.
   *
   * @returns their paths
   */
  private async candidates(): Promise<string[]> {
    const ports = await this.ports.ports()
    this.known = new Set(ports.map(p => p.path).filter(p => this.known.has(p)))

    return ports.filter(p => !isAdapter(p)).map(p => p.path)
      .filter(p => p === this.path || this.woken.has(p) || !this.known.has(p))
  }
}
