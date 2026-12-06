// The picture of a PX4Flow sensor, to focus it by (Mission Planner's PX4Flow). The sensor is connected by itself, on USB: it
// speaks MAVLink, and sends whole pictures while its parameter VIDEO_ONLY is 1.
import type { ControlOutcome, FlowImage, FlowState } from '@flight-deck/contract'
import {
  DataTransmissionHandshake, EncapsulatedData, Heartbeat, MavLinkConnection, MavParamType, ParamSet, type Received,
} from '@flight-deck/mavlink'
import { DONE, refusal } from './outcomes'
import type { PortChoice, ToolPorts } from './ports'

/** The most a picture has. */
const MOST = 1_000_000

/**
 * Whether a head is of a picture that makes sense.
 *
 * @param head the head
 * @returns true when it is
 */
function isPicture(head: DataTransmissionHandshake): boolean {
  const { size, width, height, payload } = head

  return size <= MOST && width * height === size && payload > 0 && payload <= 253
}

/** Puts the pictures together. */
export class FlowPicture {
  private head: { size: number, width: number, height: number, packets: number, payload: number } | null = null
  private bytes = new Uint8Array(0)
  private readonly parts = new Set<number>()

  /**
   * Takes the head of a picture.
   *
   * @param head the head
   */
  begin(head: DataTransmissionHandshake): void {
    const { size, width, height, packets, payload } = head
    const good = isPicture(head)
    this.head = good ? { size, width, height, packets, payload } : null
    this.bytes = new Uint8Array(good ? size : 0)
    this.parts.clear()
  }

  /**
   * Takes a part of it.
   *
   * @param part the part
   * @returns the picture once all of it came, else null
   */
  add(part: EncapsulatedData): FlowImage | null {
    const { head } = this
    if (head === null || part.seqnr >= head.packets) {
      return null
    }
    const at = part.seqnr * head.payload
    this.bytes.set(part.data.slice(0, Math.max(0, Math.min(head.payload, head.size - at))), Math.min(at, head.size))
    this.parts.add(part.seqnr)

    return this.parts.size < head.packets
      ? null
      : { width: head.width, height: head.height, pixels: Buffer.from(this.bytes).toString('base64') }
  }
}

/** Who hears the sensor. */
export interface FlowListener {
  /** It was started or stopped. */
  state(state: FlowState): void
  /** A picture came. */
  image(image: FlowImage): void
}

/** The sensor. */
export class Flow {
  private run: { release: () => void, conn: MavLinkConnection, sensor: Received } | null = null
  private opening = false

  /**
   * The sensor.
   *
   * @param ports opens its port
   * @param listener who hears it
   * @param wait how long it is waited for (ms)
   */
  constructor(
    private readonly ports: Pick<ToolPorts, 'open'>,
    private readonly listener: FlowListener,
    private readonly wait = 5000,
  ) {}

  /**
   * Starts the pictures.
   *
   * @param port the port
   * @returns how it went
   */
  async start(port: PortChoice): Promise<ControlOutcome> {
    if (this.run !== null || this.opening) {
      return refusal('flow.reason.running')
    }
    this.opening = true

    try {
      return await this.open(port)
    } finally {
      this.opening = false
    }
  }

  /**
   * Opens the port and asks for the pictures.
   *
   * @param port the port
   * @returns how it went
   */
  private async open(port: PortChoice): Promise<ControlOutcome> {
    const opened = await this.ports.open(port)
    if (!opened.ok) {
      return opened
    }
    const conn = new MavLinkConnection(opened.stream)
    void this.follow(conn)
    const sensor = await conn.waitFor(r => r.message instanceof Heartbeat, this.wait)
    if (sensor === null) {
      opened.release()

      return refusal('flow.reason.none')
    }
    this.run = { release: opened.release, conn, sensor }
    this.listener.state({ on: true })
    await this.video(true)

    return DONE
  }

  /**
   * Takes the pictures until the port ends.
   *
   * @param conn the connection
   */
  private async follow(conn: MavLinkConnection): Promise<void> {
    const picture = new FlowPicture()
    conn.on(({ message }) => {
      if (message instanceof DataTransmissionHandshake) {
        picture.begin(message)
      }
      const image = message instanceof EncapsulatedData ? picture.add(message) : null

      if (image !== null) {
        this.listener.image(image)
      }
    })
    await conn.run().catch(() => undefined)

    if (this.run?.conn === conn) {
      this.end()
    }
  }

  /**
   * Turns the pictures on or off.
   *
   * @param on which
   */
  private async video(on: boolean): Promise<void> {
    const { conn, sensor } = this.run!
    await conn.send(Object.assign(new ParamSet(), {
      targetSystem: sensor.packet.header.sysid, targetComponent: sensor.packet.header.compid, paramId: 'VIDEO_ONLY',
      paramValue: on ? 1 : 0, paramType: MavParamType.REAL32,
    })).catch(() => undefined)
  }

  /** It ended. */
  private end(): void {
    this.run?.release()
    this.run = null
    this.listener.state({ on: false })
  }

  /**
   * Stops the pictures: the sensor measures again.
   *
   * @returns done
   */
  async stop(): Promise<ControlOutcome> {
    if (this.run !== null) {
      await this.video(false)
    }
    this.end()

    return DONE
  }
}
