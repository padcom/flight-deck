// One of the vehicle's serial ports (its GPS) for a program of this computer's (Mission Planner's GPS passthrough): what the port
// says goes to whoever connects to a TCP port here, and back. u-center sets a u-blox GPS up this way. Nobody uses the GPS
// meanwhile, the vehicle least of all: so only while it is disarmed.
import type { ControlOutcome, PassthroughSetup, PassthroughState, VehicleState } from '@flight-deck/contract'
import type { ByteStream, MavLinkConnection } from '@flight-deck/mavlink'
import { SerialControlStream } from '@flight-deck/vehicle'
import type { VehicleLink } from './link'
import { DONE, refusal } from './outcomes'
import { chunksOf } from './tap'

/** How often it is told, and looked whether it may go on (ms). */
const EVERY_MS = 500

/** What it needs of the app. */
export interface PassthroughParts {
  /** The link. */
  link: Pick<VehicleLink, 'connection'> & { vehicle(): VehicleState }
  /** Listens on a port of this computer's. */
  listen(port: number): Promise<ByteStream>
  /** Hears how it goes. */
  tell(state: PassthroughState): void
}

/** A passthrough that runs. */
interface Run {
  conn: MavLinkConnection
  port: SerialControlStream
  server: ByteStream
  timer: NodeJS.Timeout
}

/** The passthrough. */
export class Passthrough {
  private run: Run | null = null
  private opening = false
  private to = 0
  private from = 0

  /**
   * The passthrough.
   *
   * @param parts what it needs of the app
   */
  constructor(private readonly parts: PassthroughParts) {}

  /**
   * Begins.
   *
   * @param setup which port of the vehicle's, and which of this computer's
   * @returns whether it began
   */
  async start(setup: PassthroughSetup): Promise<ControlOutcome> {
    const why = this.objection()
    if (why !== null) {
      return refusal(why)
    }
    this.opening = true

    try {
      this.begin(setup, await this.parts.listen(setup.port))

      return DONE
    } catch (error) {
      return refusal('ports.reason.failed', { why: String(error) })
    } finally {
      this.opening = false
    }
  }

  /**
   * Ends it: the vehicle has its port again.
   *
   * @returns done
   */
  stop(): ControlOutcome {
    const { run } = this
    this.run = null
    clearInterval(run?.timer)
    run?.server.close()
    run?.port.close()
    this.say()

    return DONE
  }

  /**
   * Why it can't begin.
   *
   * @returns the message key, or null
   */
  private objection(): string | null {
    if (this.run !== null || this.opening) {
      return 'passthrough.reason.running'
    }

    return this.mayNot()
  }

  /**
   * Why it can't be.
   *
   * @returns the message key, or null
   */
  private mayNot(): string | null {
    if (this.parts.link.connection() === null) {
      return 'vehicle.notConnected'
    }

    return this.parts.link.vehicle().heartbeat?.armed === true ? 'action.reason.armed' : null
  }

  /**
   * Begins, once it listens.
   *
   * @param setup which port of the vehicle's
   * @param server who connects to this computer
   */
  private begin(setup: PassthroughSetup, server: ByteStream): void {
    // (it may have been armed, or lost, meanwhile)
    const why = this.mayNot()
    if (why !== null) {
      server.close()
      throw new Error(why)
    }
    const { conn, target } = this.parts.link.connection()!
    const port = new SerialControlStream(conn, target, { device: setup.device, baudrate: setup.baud, pollMs: 100 })
    this.to = 0
    this.from = 0
    this.run = { conn, port, server, timer: setInterval(() => this.round(), EVERY_MS) }
    void this.pass(port, server, size => {
      this.from += size
    })
    void this.pass(server, port, size => {
      this.to += size
    })
    this.say()
  }

  /**
   * Passes on what one says to the other.
   *
   * @param source the one
   * @param sink the other
   * @param count counts the bytes
   */
  private async pass(source: ByteStream, sink: ByteStream, count: (size: number) => void): Promise<void> {
    try {
      for await (const bytes of chunksOf(source)) {
        await sink.write(bytes)
        count(bytes.length)
      }
    } catch {
      // the one or the other closed
    }

    if (this.runsOn(source)) {
      this.stop()
    }
  }

  /**
   * Whether one of what it runs on is this.
   *
   * @param stream what
   * @returns true when it is
   */
  private runsOn(stream: ByteStream): boolean {
    return this.run !== null && (stream === this.run.port || stream === this.run.server)
  }

  /** Tells how it goes; ends it when the vehicle is armed or lost. */
  private round(): void {
    const now = this.parts.link.connection()
    if (now?.conn !== this.run!.conn || this.mayNot() !== null) {
      this.stop()
    } else {
      this.say()
    }
  }

  /** Says how it goes. */
  private say(): void {
    this.parts.tell({ on: this.run !== null, toVehicle: this.to, fromVehicle: this.from })
  }
}
