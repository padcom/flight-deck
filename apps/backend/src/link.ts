// The link to one vehicle: opens a byte stream to it (the simulator, UDP or TCP), runs a MAVLink connection over it,
// waits to hear a vehicle, then keeps what is known of it (packages/vehicle's state model) and its messages, and tells
// the UI: the link's state when it changes, the vehicle's state at most `STATE_HZ` times a second (the reactive path),
// every message as it arrives. One vehicle at a time for now; several come with the multi-vehicle store.
import type { ControlOutcome, LinkState, LinkTarget, VehicleMessage } from '@flight-deck/contract'
import { STATE_HZ } from '@flight-deck/contract'
import {
  ArdupilotmegaMavCmd, type ByteStream, CommandLong, Heartbeat, MavDataStream, MavLinkConnection, MavType, type Received,
  RequestDataStream,
} from '@flight-deck/mavlink'
import {
  type ControlResult, HeartbeatSender, StatusTextReader, VehicleControl, type VehicleState, applyMessage, emptyState,
} from '@flight-deck/vehicle'
import { type ParamsListener, VehicleParams } from './params'
import { HeartbeatWatchdog } from './watchdog'

/** Opens a byte stream to a target. */
export type StreamOpener = (target: LinkTarget) => Promise<ByteStream>

/** Who hears what the link has to say. */
export interface LinkListener {
  /** The link changed. */
  state(state: LinkState): void
  /** The vehicle's state changed (at most `STATE_HZ` times a second). */
  vehicle(state: VehicleState): void
  /** A message from the vehicle. */
  message(message: VehicleMessage): void
  /** The vehicle's parameters changed state or values (optional: tests leave it out). */
  params?: ParamsListener
}

/** How the link works. */
export interface LinkOptions {
  /** How long to wait for the vehicle's first heartbeat (ms). */
  heardWithinMs?: number
  /** The clock (ms since 1970). */
  clock?: () => number
  /** How long without the vehicle's heartbeat means the link is lost (ms). */
  lostAfterMs?: number
  /** How often to look for that (ms). */
  watchEveryMs?: number
}

/** A parameters listener that hears nothing. */
const QUIET_PARAMS: ParamsListener = { state: () => undefined, changed: () => undefined }

/** How many messages are kept. */
export const MESSAGES_KEPT = 500

/** One connected vehicle and what listens to it. */
interface Session {
  conn: MavLinkConnection
  target: LinkTarget
  system: number
  control: VehicleControl
  params: VehicleParams
  stop: () => void
}

/**
 * Whether a message is a vehicle's heartbeat (not a ground station's, nor our own echo).
 *
 * @param r the message received
 * @returns true for a vehicle's
 */
function vehicleHeartbeat(r: Received): boolean {
  return r.message instanceof Heartbeat && r.message.type !== MavType.GCS && r.packet.header.sysid !== 255
}

/**
 * Asks the vehicle for its telemetry, all streams at `STATE_HZ`, as Mission Planner does when it connects.
 *
 * @param conn the connection
 * @param system the vehicle's system id
 */
async function requestStreams(conn: MavLinkConnection, system: number): Promise<void> {
  const request = Object.assign(new RequestDataStream(), {
    targetSystem: system, targetComponent: 1, reqStreamId: MavDataStream.ALL, reqMessageRate: STATE_HZ, startStop: 1,
  })
  await conn.send(request)
}

/**
 * Asks the vehicle to say again what it said at boot: its firmware, board and frame (ArduPilot sends this banner as
 * STATUSTEXT on MAV_CMD_DO_SEND_BANNER, and when a parameter download starts). The answer is not waited for: a vehicle
 * that doesn't know the command just says so.
 *
 * @param conn the connection
 * @param system the vehicle's system id
 */
async function requestBanner(conn: MavLinkConnection, system: number): Promise<void> {
  const request = Object.assign(new CommandLong(), {
    targetSystem: system, targetComponent: 1, command: ArdupilotmegaMavCmd.DO_SEND_BANNER, confirmation: 0,
  })
  await conn.send(request)
}

/**
 * A command's result as the UI hears it.
 *
 * @param result the result
 * @returns the outcome
 */
export function outcomeOf(result: ControlResult): ControlOutcome {
  return result.accepted ? { ok: true } : { ok: false, reasonKey: 'vehicle.refused', reasonParams: { result: result.name } }
}

/**
 * The text of an error.
 *
 * @param error what was thrown
 * @returns its message
 */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** The link to one vehicle. */
export class VehicleLink {
  private current: LinkState = { kind: 'disconnected' }
  private known: VehicleState = emptyState()
  private received: VehicleMessage[] = []
  private session: Session | null = null
  private readonly options: Required<LinkOptions>

  /**
   * A link, not connected.
   *
   * @param open opens a stream to a target
   * @param listener who hears what the link has to say
   * @param options how it works
   */
  constructor(private readonly open: StreamOpener, private readonly listener: LinkListener, options: LinkOptions = {}) {
    this.options = { heardWithinMs: 5000, clock: Date.now, lostAfterMs: 5000, watchEveryMs: 500, ...options }
  }

  /**
   * The link as it is now.
   *
   * @returns its state
   */
  state(): LinkState {
    return this.current
  }

  /**
   * What is known of the vehicle.
   *
   * @returns its state
   */
  vehicle(): VehicleState {
    return this.known
  }

  /**
   * The messages received on this link, oldest first.
   *
   * @returns a copy of the list
   */
  messages(): VehicleMessage[] {
    return [...this.received]
  }

  /**
   * Connects to a target, dropping the link there was.
   *
   * @param target where the vehicle is
   * @returns the link once a vehicle is heard, or why not
   */
  async connect(target: LinkTarget): Promise<LinkState> {
    await this.disconnect()
    this.change({ kind: 'connecting', target })

    try {
      const conn = new MavLinkConnection(await this.open(target))

      return await this.listen(conn, target)
    } catch (error) {
      return this.change({ kind: 'failed', target, error: errorText(error) })
    }
  }

  /**
   * Drops the link.
   *
   * @returns the link, disconnected
   */
  async disconnect(): Promise<LinkState> {
    const { session } = this
    this.session = null

    if (session !== null) {
      session.stop()
      await session.conn.close()
    }
    this.known = emptyState()
    this.received = []

    return this.current.kind === 'disconnected' ? this.current : this.change({ kind: 'disconnected' })
  }

  /**
   * The connected vehicle's parameters.
   *
   * @returns them, or null when there's no vehicle
   */
  params(): VehicleParams | null {
    return this.session?.params ?? null
  }

  /**
   * Runs a command on the vehicle.
   *
   * @param command what to do with its controls
   * @returns how it ended
   */
  async control(command: (control: VehicleControl) => Promise<ControlResult>): Promise<ControlOutcome> {
    if (this.session === null) {
      return { ok: false, reasonKey: 'vehicle.notConnected' }
    }

    return outcomeOf(await command(this.session.control))
  }

  /**
   * Runs the connection and waits for a vehicle; then follows it.
   *
   * @param conn the connection
   * @param target where it goes
   * @returns the link
   */
  private async listen(conn: MavLinkConnection, target: LinkTarget): Promise<LinkState> {
    const running = conn.run()
    const beats = new HeartbeatSender(conn)
    beats.start()
    const first = await conn.waitFor(vehicleHeartbeat, this.options.heardWithinMs)
    if (first === null) {
      beats.stop()
      await conn.close()

      return this.change({ kind: 'failed', target, error: 'No vehicle was heard' })
    }
    const system = first.packet.header.sysid
    // The first heartbeat is known at once (what the vehicle is: the parameter definitions depend on it).
    this.known = applyMessage(this.known, first.message!, this.options.clock())
    const session = this.follow({ conn, target, system, beats })
    this.session = session
    void this.endWith(session, running)
    await requestStreams(conn, system)
    await requestBanner(conn, system)

    return this.change({ kind: 'connected', target, system })
  }

  /**
   * Says when the vehicle stops being heard (`lost`), and when it is heard again (`connected`).
   *
   * @param conn the connection
   * @param target where it goes
   * @param system the vehicle's system id
   * @returns the watchdog
   */
  private watch(conn: MavLinkConnection, target: LinkTarget, system: number): HeartbeatWatchdog {
    const { lostAfterMs, watchEveryMs: everyMs, clock } = this.options

    return new HeartbeatWatchdog(conn, system, {
      lost: () => this.change({ kind: 'lost', target, system, since: clock() - lostAfterMs }),
      back: () => this.change({ kind: 'connected', target, system }),
    }, { lostAfterMs, everyMs, clock })
  }

  /**
   * Ends a session when its connection ends by itself (the port closed or failed: a cable pulled): the link `failed`,
   * with why. A connection ended by `disconnect` or `connect` isn't this session's any more, and is left alone.
   *
   * @param session the session
   * @param running the connection's run
   */
  private async endWith(session: Session, running: Promise<void>): Promise<void> {
    let error = 'The connection closed'
    try {
      await running
    } catch (thrown) {
      error = errorText(thrown)
    }

    if (this.session === session) {
      this.session = null
      session.stop()
      this.known = emptyState()
      this.change({ kind: 'failed', target: session.target, error, ended: true })
    }
  }

  /**
   * Keeps the state of a vehicle and its messages, and sends them on.
   *
   * @param parts the connection, its target, the vehicle's system id and our heartbeat
   * @param parts.conn the connection
   * @param parts.target where it goes
   * @param parts.system the vehicle's system id
   * @param parts.beats our heartbeat
   * @returns the session
   */
  private follow(parts: { conn: MavLinkConnection, target: LinkTarget, system: number, beats: HeartbeatSender }): Session {
    const { conn, target, system, beats } = parts
    let dirty = false
    const listener = conn.on(r => {
      if (r.message !== null && r.packet.header.sysid === system) {
        this.known = applyMessage(this.known, r.message, this.options.clock())
        dirty = true
      }
    })
    const timer = setInterval(() => {
      if (dirty) {
        dirty = false
        this.listener.vehicle(this.known)
      }
    }, 1000 / STATE_HZ)
    const texts = new StatusTextReader(conn)
    texts.onMessage(m => this.heard({ at: this.options.clock(), severity: m.severity, text: m.text }))

    const params = new VehicleParams(conn, { system, component: 1 }, this.listener.params ?? QUIET_PARAMS)
    const watchdog = this.watch(conn, target, system)
    const stop = (): void => {
      watchdog.stop()
      params.stop()
      clearInterval(timer)
      conn.off(listener)
      texts.stop()
      beats.stop()
    }

    return { conn, target, system, control: new VehicleControl(conn, { system, component: 1 }), params, stop }
  }

  /**
   * Keeps a message and sends it on.
   *
   * @param message the message
   */
  private heard(message: VehicleMessage): void {
    this.received = [...this.received.slice(1 - MESSAGES_KEPT), message]
    this.listener.message(message)
  }

  /**
   * Changes the link's state and says so.
   *
   * @param state the new state
   * @returns the same
   */
  private change(state: LinkState): LinkState {
    this.current = state
    this.listener.state(state)

    return state
  }
}
