// The serial ports the tools open for themselves (a telemetry radio to set up, a base station, a terminal), besides the link's:
// refused while the link or another tool has the port, or a firmware is being written.
import type { ControlOutcome, LinkState } from '@flight-deck/contract'
import type { ByteStream } from '@flight-deck/mavlink'
import { refusal } from './outcomes'

/** A serial port, and the speed it is opened at. */
export interface PortChoice {
  /** Where it is. */
  path: string
  /** Its baud rate. */
  baud: number
}

/** A port that was opened, or why not. */
export type OpenedPort = { ok: true, stream: ByteStream, release: () => void } | Extract<ControlOutcome, { ok: false }>

/** What the ports are opened with. */
export interface PortParts {
  /** The link as it is. */
  link: () => LinkState
  /** Whether a firmware is being written. */
  busy: () => boolean
  /** Opens a port. */
  open: (path: string, baud: number) => Promise<ByteStream>
}

/** The kinds of link that hold their port. */
const HOLDING = new Set<LinkState['kind']>(['connecting', 'connected', 'lost'])

/**
 * The port a link holds.
 *
 * @param link the link
 * @returns its path, or null for none
 */
function heldBy(link: LinkState): string | null {
  if (!HOLDING.has(link.kind) || !('target' in link)) {
    return null
  }

  return link.target.kind === 'serial' ? link.target.path : null
}

/**
 * The port of the vehicle's that is meant (`vehicle:0`, a SERIAL_CONTROL_DEV).
 *
 * @param path a port
 * @returns its number; null for a port of this computer's
 */
export function vehiclePort(path: string): number | null {
  const found = /^vehicle:(?<device>\d+)$/u.exec(path)

  return found === null ? null : Number(found.groups!.device)
}

/** The tools' serial ports. */
export class ToolPorts {
  private readonly taken = new Set<string>()

  /**
   * The ports.
   *
   * @param parts what they are opened with
   */
  constructor(private readonly parts: PortParts) {}

  /**
   * Why a port cannot be opened.
   *
   * @param path the port
   * @returns the reason's key, or null when it can
   */
  private objection(path: string): string | null {
    if (path === '') {
      return 'ports.reason.none'
    }
    if (this.parts.busy()) {
      return 'firmware.reason.busy'
    }

    return this.beyond(path) ? 'vehicle.notConnected' : this.taking(path)
  }

  /**
   * Whether a port is in use here.
   *
   * @param path the port
   * @returns true when the link or a tool has it
   */
  private inUse(path: string): boolean {
    return this.taken.has(path) || heldBy(this.parts.link()) === path
  }

  /**
   * Whether a port is one of a vehicle's, and there is none.
   *
   * @param path the port
   * @returns true when it is
   */
  private beyond(path: string): boolean {
    return vehiclePort(path) !== null && this.parts.link().kind !== 'connected'
  }

  /**
   * Why a port can't be taken.
   *
   * @param path the port
   * @returns why, as a message key; null when it can
   */
  private taking(path: string): string | null {
    return this.inUse(path) ? 'ports.reason.inUse' : null
  }

  /**
   * Opens a port for a tool.
   *
   * @param port the port
   * @param port.path where it is
   * @param port.baud its speed
   * @returns the stream and what closes it, or why not
   */
  async open({ path, baud }: PortChoice): Promise<OpenedPort> {
    const why = this.objection(path)
    if (why !== null) {
      return refusal(why) as Extract<ControlOutcome, { ok: false }>
    }
    this.taken.add(path)

    try {
      const stream = await this.parts.open(path, baud)
      const release = (): void => {
        this.taken.delete(path)
        stream.close()
      }

      return { ok: true, stream, release }
    } catch (error) {
      this.taken.delete(path)

      return refusal('ports.reason.failed', { why: String(error) }) as Extract<ControlOutcome, { ok: false }>
    }
  }
}
