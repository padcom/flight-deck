// Writing a CubeID's firmware (Mission Planner's CubeID Update): the Remote ID module is reached at a serial port, its own or
// through the flight controller's serial passthrough. It asks for the firmware from where it is (an offset), a piece at a time,
// and checks the whole by its CRC before it uses it.
import { crc32 } from 'node:zlib'
import type { ControlOutcome, CubeIdState } from '@flight-deck/contract'
import {
  EncapsulatedData, Heartbeat, MavLinkConnection, MavLinkData, MessageInfo, type Received, defaultRegistry, delay, readU32,
  writeUint,
} from '@flight-deck/mavlink'
import { DONE, refusal } from './outcomes'
import type { PortChoice, ToolPorts } from './ports'

/** Where CubePilot keeps the firmware. */
export const CUBEID_URL = 'https://firmware.cubepilot.org/UAVCAN/com.cubepilot.cubeid/1.0/serial_fw_update.bin'

/** The component a Remote ID module is. */
const REMOTE_ID = 236
/** The bytes of a piece. */
const PIECE = 252
/** The bytes an ENCAPSULATED_DATA has room for. */
const ROOM = 253
/** The most a firmware has. */
const MOST = 4_194_304

/** How long it waits (ms): for the module, between two starts, without an answer, and for the download. */
const WAITS = { module: 10_000, between: 1000, silence: 15_000, download: 60_000 }

/** CUBEPILOT_FIRMWARE_UPDATE_START: here is a firmware, this long. */
export class CubeIdStart extends MavLinkData {
  /** What the message is. */
  static readonly INFO: MessageInfo = new MessageInfo({
    id: 50_004, name: 'CUBEPILOT_FIRMWARE_UPDATE_START', payloadLength: 10, basePayloadLength: 10, magic: 240, fields: [],
  }, payload => CubeIdStart.decode(payload))

  /** Its length. */
  size = 0
  /** Its CRC. */
  crc = 0
  /** Who it is for. */
  target = { system: 0, component: 0 }

  /**
   * The message in a payload.
   *
   * @param payload the payload
   * @returns the message
   */
  static decode(payload: Uint8Array): CubeIdStart {
    return Object.assign(new CubeIdStart(), { size: readU32(payload, 0), crc: readU32(payload, 4) })
  }

  /**
   * Writes the payload.
   *
   * @param into where to
   * @param at from where
   */
  override encode(into: Uint8Array, at: number): void {
    writeUint(into, at, 4, this.size)
    writeUint(into, at + 4, 4, this.crc)
    writeUint(into, at + 8, 1, this.target.system)
    writeUint(into, at + 9, 1, this.target.component)
  }

  /**
   * What the message is.
   *
   * @returns it
   */
  override info(): MessageInfo {
    return CubeIdStart.INFO
  }
}

/** CUBEPILOT_FIRMWARE_UPDATE_RESP: go on from here. */
export class CubeIdAnswer extends MavLinkData {
  /** What the message is. */
  static readonly INFO: MessageInfo = new MessageInfo({
    id: 50_005, name: 'CUBEPILOT_FIRMWARE_UPDATE_RESP', payloadLength: 6, basePayloadLength: 6, magic: 152, fields: [],
  }, payload => CubeIdAnswer.decode(payload))

  /** From where. */
  offset = 0

  /**
   * The message in a payload.
   *
   * @param payload the payload
   * @returns the message
   */
  static decode(payload: Uint8Array): CubeIdAnswer {
    return Object.assign(new CubeIdAnswer(), { offset: readU32(payload, 0) })
  }

  /**
   * Writes the payload.
   *
   * @param into where to
   * @param at from where
   */
  override encode(into: Uint8Array, at: number): void {
    writeUint(into, at, 4, this.offset)
    writeUint(into, at + 4, 2, 0)
  }

  /**
   * What the message is.
   *
   * @returns it
   */
  override info(): MessageInfo {
    return CubeIdAnswer.INFO
  }
}

/**
 * A connection that knows the module's messages.
 *
 * @param stream the port
 * @returns the connection
 */
export function cubeIdConnection(stream: ConstructorParameters<typeof MavLinkConnection>[0]): MavLinkConnection {
  const registry = defaultRegistry()
  registry.add(new Map([CubeIdStart.INFO, CubeIdAnswer.INFO].map(info => [info.id, info])))

  return new MavLinkConnection(stream, { registry })
}

/**
 * Whether a message is a Remote ID module's heartbeat.
 *
 * @param r the message
 * @returns true when it is
 */
function isModule(r: Received): boolean {
  return r.message instanceof Heartbeat && r.packet.header.compid === REMOTE_ID
}

/** A failure, as a message key of the UI. */
class Failure extends Error {}

/**
 * Whether an answer is a firmware: a page in place of one is as much an error as none.
 *
 * @param answer the answer
 * @param length how long it is
 * @returns true when it is
 */
function isFirmware(answer: Response, length: number): boolean {
  const page = String(answer.headers.get('content-type')).startsWith('text/')

  return answer.ok && !page && length >= PIECE && length <= MOST
}

/** What the update works with. */
export interface CubeIdParts {
  /** Opens the port. */
  ports: Pick<ToolPorts, 'open'>
  /** Hears how it goes. */
  tell: (state: CubeIdState) => void
  /** Asks CubePilot's server. */
  fetch?: typeof fetch | undefined
  /** How long it waits. */
  waits?: typeof WAITS
}

/** The update. */
export class CubeId {
  private stopper: AbortController | null = null

  /**
   * The update.
   *
   * @param parts what it works with
   */
  constructor(private readonly parts: CubeIdParts) {}

  /**
   * The waits.
   *
   * @returns them
   */
  private waits(): typeof WAITS {
    return this.parts.waits ?? WAITS
  }

  /**
   * Starts; how it goes is told.
   *
   * @param port the port
   * @returns whether it started
   */
  start(port: PortChoice): ControlOutcome {
    if (this.stopper !== null) {
      return refusal('cubeid.reason.running')
    }
    this.stopper = new AbortController()
    void this.run(port, this.stopper.signal)

    return DONE
  }

  /**
   * Stops.
   *
   * @returns done
   */
  stop(): ControlOutcome {
    this.stopper?.abort()

    return DONE
  }

  /**
   * Downloads and writes.
   *
   * @param port the port
   * @param signal tells when it is stopped
   */
  private async run(port: PortChoice, signal: AbortSignal): Promise<void> {
    try {
      this.parts.tell({ phase: 'download', progress: 0 })
      const firmware = await this.download(signal)
      await this.at(port, firmware, signal)
      this.parts.tell({ phase: 'done', progress: 1 })
    } catch (error) {
      const reasonKey = error instanceof Failure ? error.message : 'cubeid.reason.server'
      this.parts.tell({ phase: 'failed', progress: 0, reasonKey: signal.aborted ? 'cubeid.reason.stopped' : reasonKey })
    } finally {
      this.stopper = null
    }
  }

  /**
   * Downloads the firmware.
   *
   * @param signal tells when it is stopped
   * @returns the firmware
   */
  private async download(signal: AbortSignal): Promise<Uint8Array> {
    const limit = AbortSignal.any([signal, AbortSignal.timeout(this.waits().download)])
    const answer = await (this.parts.fetch ?? fetch)(CUBEID_URL, { signal: limit })
    const bytes = new Uint8Array(await answer.arrayBuffer())
    if (isFirmware(answer, bytes.length)) {
      return bytes
    }
    throw new Failure('cubeid.reason.server')
  }

  /**
   * Opens the port and writes the firmware.
   *
   * @param port the port
   * @param firmware the firmware
   * @param signal tells when it is stopped
   */
  private async at(port: PortChoice, firmware: Uint8Array, signal: AbortSignal): Promise<void> {
    const opened = await this.ports(port)
    const conn = cubeIdConnection(opened.stream)
    void this.follow(conn)

    try {
      this.parts.tell({ phase: 'wait', progress: 0 })
      const module = await conn.waitFor(isModule, this.waits().module, signal)
      if (module === null) {
        throw new Failure('cubeid.reason.none')
      }
      await this.write(conn, module, firmware, signal)
    } finally {
      opened.release()
    }
  }

  /**
   * Takes what the module says, until the port ends.
   *
   * @param conn the connection
   */
  private async follow(conn: MavLinkConnection): Promise<void> {
    await conn.run().catch(() => undefined)
  }

  /**
   * Opens the port.
   *
   * @param port the port
   * @returns the port, opened
   */
  private async ports(port: PortChoice) {
    const opened = await this.parts.ports.open(port)
    if (!opened.ok) {
      throw new Failure(opened.reasonKey === 'ports.reason.failed' ? 'cubeid.reason.port' : opened.reasonKey)
    }

    return opened
  }

  /**
   * Gives the module the pieces it asks for, until it has them all.
   *
   * @param conn the connection
   * @param module the module's heartbeat
   * @param firmware the firmware
   * @param signal tells when it is stopped
   */
  private async write(conn: MavLinkConnection, module: Received, firmware: Uint8Array, signal: AbortSignal): Promise<void> {
    const { sysid: system, compid: component } = module.packet.header
    const start = Object.assign(new CubeIdStart(), {
      size: firmware.length, crc: crc32(firmware), target: { system, component },
    })
    const heard = { at: Date.now(), offset: 0 }
    const listener = conn.on(({ message }) => {
      if (message instanceof CubeIdAnswer) {
        heard.at = Date.now()
        heard.offset = message.offset
        void this.give(conn, firmware, message.offset)
      }
    })

    const going = (): boolean => !signal.aborted && Date.now() - heard.at < this.waits().silence

    while (heard.offset < firmware.length && going()) {
      // The start is said again all the time: an answer that got lost comes again.
      // eslint-disable-next-line no-await-in-loop -- one after the other
      await conn.send(start).catch(() => undefined)
      // eslint-disable-next-line no-await-in-loop -- one after the other
      await delay(this.waits().between, signal).catch(() => undefined)
    }
    conn.off(listener)

    if (heard.offset < firmware.length) {
      throw new Failure('cubeid.reason.silent')
    }
  }

  /**
   * Gives the module a piece.
   *
   * @param conn the connection
   * @param firmware the firmware
   * @param offset from where
   */
  private async give(conn: MavLinkConnection, firmware: Uint8Array, offset: number): Promise<void> {
    const piece = firmware.subarray(offset, offset + PIECE)
    this.parts.tell({ phase: 'write', progress: Math.min(1, offset / firmware.length) })

    if (piece.length > 0) {
      const data = [...piece, ...Array.from({ length: ROOM - piece.length }, () => 0)]
      const message = Object.assign(new EncapsulatedData(), { seqnr: Math.floor(offset / PIECE), data })
      await conn.send(message).catch(() => undefined)
    }
  }
}
