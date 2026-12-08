// One vehicle on a link: what is known of it (packages/vehicle's state model), its parameters, its controls, and whether it is
// still heard (its own heartbeat watchdog). A link has one per system id heard; the link sends their states on, and their fast
// values to the frame path.
import type { TelemetryRates } from '@flight-deck/contract'
import {
  ArdupilotmegaMavCmd, Attitude, CommandLong, Heartbeat, HomePosition,
  type MavLinkConnection, type MavLinkData, GlobalPositionInt, MavCmd, MavDataStream, RequestDataStream, SysStatus, SystemTime,
} from '@flight-deck/mavlink'
import { type Target, VehicleControl, type VehicleState, applyMessage, emptyState } from '@flight-deck/vehicle'
import { type ParamsListener, VehicleParams } from './params'
import { LinkQuality } from './linkQuality'
import { HeartbeatWatchdog } from './watchdog'

/**
 * Whether a vehicle is armed.
 *
 * @param state its state
 * @returns whether it is, or undefined when that is not known
 */
function armedOf(state: VehicleState): boolean | undefined {
  return state.heartbeat?.armed
}

/** How often a home that is not known is asked for (ms). */
const HOME_EVERY_MS = 10_000

/** How long a vehicle may send heartbeats alone before it is asked for its telemetry again: it rebooted, or wasn't ready (ms). */
const SILENT_MS = 5000

/** How far a vehicle's clock goes back when it rebooted, not when messages come out of order (ms). */
const BACK_MS = 2000

/** How often the vehicle is asked for ATTITUDE (the frame path's HUD): 50 Hz, the budget's rate. */
export const ATTITUDE_HZ = 50

/** What a session tells. */
export interface SessionListener {
  /** The vehicle stopped being heard. */
  lost(system: number): void
  /** It is heard again. */
  back(system: number): void
  /** Its parameters changed state or values. */
  params: ParamsListener
}

/** How a session works. */
export interface SessionOptions {
  /** The clock (ms since 1970). */
  clock: () => number
  /** How long without the vehicle's heartbeat means it is lost (ms). */
  lostAfterMs: number
  /** How often to look for that (ms). */
  watchEveryMs: number
  /** How often to ask for telemetry (the link's own object: it changes). */
  rates: Readonly<TelemetryRates>
}

/**
 * A COMMAND_LONG to the vehicle's autopilot.
 *
 * @param target the vehicle
 * @param command the command
 * @param params its first parameters
 * @returns the message
 */
function commandTo(target: Target, command: number, params: number[] = []): CommandLong {
  const [param1 = 0, param2 = 0] = params

  return Object.assign(new CommandLong(), {
    targetSystem: target.system, targetComponent: target.component, command, confirmation: 0, param1, param2,
  })
}

/**
 * What asks the vehicle for a stream.
 *
 * @param target the vehicle
 * @param stream the stream
 * @param hz the rate
 * @returns the message
 */
function streamRequest(target: Target, stream: number, hz: number): RequestDataStream {
  return Object.assign(new RequestDataStream(), {
    targetSystem: target.system, targetComponent: target.component, reqStreamId: stream, reqMessageRate: hz, startStop: 1,
  })
}

/** The streams that may have a rate of their own. */
const STREAMS = [
  ['position', MavDataStream.POSITION],
  ['status', MavDataStream.EXTENDED_STATUS],
  ['rc', MavDataStream.RC_CHANNELS],
  ['sensors', MavDataStream.RAW_SENSORS],
  ['sensors', MavDataStream.EXTRA3],
] as const

/**
 * What asks the vehicle for its telemetry: all streams at one rate, as Mission Planner does when it connects, then those with a
 * rate of their own.
 *
 * @param target the vehicle
 * @param rates the rates
 * @returns the messages
 */
function streamRequests(target: Target, rates: Readonly<TelemetryRates>): RequestDataStream[] {
  const own = STREAMS.map(([name, stream]) => [stream, rates[name] ?? 0] as const).filter(([, hz]) => hz > 0)

  return [[MavDataStream.ALL, rates.all] as const, ...own].map(([stream, hz]) => streamRequest(target, stream, hz))
}

/** A session's parts, made by the link. */
export interface SessionParts {
  /** The connection. */
  conn: MavLinkConnection
  /** The vehicle's system id. */
  system: number
  /** Its MAV_TYPE, from its first heartbeat. */
  type: number
}

/** One vehicle of a link. */
export class VehicleSession {
  /** The connection. */
  readonly conn: MavLinkConnection
  /** The vehicle's system id. */
  readonly system: number
  /** Its MAV_TYPE, from its first heartbeat. */
  readonly type: number
  /** Its parameters. */
  readonly params: VehicleParams
  /** Its controls. */
  readonly control: VehicleControl
  private known: VehicleState = emptyState()
  private changed = false
  private lostAt = 0
  /** How much of what it sends arrives. */
  private readonly quality = new LinkQuality()
  /** When it was last asked for its telemetry or sent it, and whether it sent any since (SYS_STATUS is in every request). */
  private telemetryAt: number
  private telling = false
  /** Its clock (ms since it booted). */
  private bootMs = 0
  /** When its home was asked for (ms). */
  private homeAskedAt = -Infinity
  private readonly watchdog: HeartbeatWatchdog

  /**
   * Starts following a vehicle.
   *
   * @param parts the connection, the vehicle's system id and type
   * @param listener who hears about it
   * @param options how it works
   */
  constructor(parts: SessionParts, listener: SessionListener, private readonly options: SessionOptions) {
    const { conn, system, type } = parts
    this.conn = conn
    this.system = system
    this.type = type
    this.telemetryAt = options.clock()
    this.params = new VehicleParams(conn, this.target(), listener.params)
    this.control = new VehicleControl(conn, this.target())

    const lost = (): void => {
      this.lostAt = options.clock() - options.lostAfterMs
      listener.lost(system)
    }
    this.watchdog = new HeartbeatWatchdog(conn, system, { lost, back: () => listener.back(system) }, {
      lostAfterMs: options.lostAfterMs, everyMs: options.watchEveryMs, clock: options.clock,
    })
  }

  /**
   * The vehicle's address: its autopilot.
   *
   * @returns the target
   */
  target(): Target {
    return { system: this.system, component: 1 }
  }

  /**
   * What is known of it.
   *
   * @returns its state
   */
  state(): VehicleState {
    return this.known
  }

  /**
   * Whether it hasn't been heard for a while.
   *
   * @returns true when it is lost
   */
  lost(): boolean {
    return this.watchdog.lost()
  }

  /**
   * When it was last heard, once it is lost.
   *
   * @returns ms since 1970
   */
  lostSince(): number {
    return this.lostAt
  }

  /**
   * Takes a message the vehicle sent.
   *
   * @param message the message
   * @returns its state after it
   */
  apply(message: MavLinkData): VehicleState {
    const next = applyMessage(this.known, message, this.options.clock())
    const before = this.known
    this.changed ||= next !== this.known
    this.known = next

    this.followTelemetry(message)

    if (message instanceof Heartbeat) {
      void this.seekHome(before)
    }

    return next
  }

  /**
   * Asks for the telemetry again when the vehicle forgot that it was asked: its clock went back, or only heartbeats come.
   *
   * @param message a message of the vehicle's
   */
  private followTelemetry(message: MavLinkData): void {
    const now = this.options.clock()
    if (message instanceof SysStatus) {
      this.telemetryAt = now
      this.telling = true
    }
    const forgot = message instanceof Heartbeat ? now - this.telemetryAt >= SILENT_MS : this.rebooted(message)
    if (forgot) {
      const banner = this.telling
      this.telemetryAt = now
      this.telling = false
      void this.start(banner)
    }
  }

  /**
   * Whether a message shows that the vehicle rebooted.
   *
   * @param message the message
   * @returns true when its clock went back
   */
  private rebooted(message: MavLinkData): boolean {
    if (!(message instanceof GlobalPositionInt || message instanceof SystemTime)) {
      return false
    }
    const back = message.timeBootMs + BACK_MS < this.bootMs
    this.bootMs = message.timeBootMs

    return back
  }

  /**
   * Counts a packet of the vehicle's.
   *
   * @param header its header
   * @param header.compid who sent it
   * @param header.seq its number
   */
  count(header: { compid: number, seq: number }): void {
    const linkQuality = header.compid === this.target().component ? this.quality.add(header.seq) : null
    if (linkQuality !== null) {
      this.note({ linkQuality, packetsHeard: this.quality.heard, packetsLost: this.quality.lost })
    }
  }

  /**
   * Notes values that are not of a message.
   *
   * @param values the values
   */
  note(values: Readonly<Record<string, number>>): void {
    this.known = { ...this.known, values: { ...this.known.values, ...values } }
    this.changed = true
  }

  /**
   * Asks for the vehicle's home, which it sends by itself only when it is set: when it was armed or disarmed, and now and then
   * while it is not known.
   *
   * @param before its state before the heartbeat that came
   */
  private async seekHome(before: VehicleState): Promise<void> {
    const { home } = this.known
    const time = this.options.clock()
    const due = home === null && time - this.homeAskedAt >= HOME_EVERY_MS
    if (due || armedOf(this.known) !== armedOf(before)) {
      this.homeAskedAt = time
      await this.tell(commandTo(this.target(), MavCmd.REQUEST_MESSAGE, [HomePosition.MSG_ID]))
    }
  }

  /**
   * Sends a command whose answer nobody waits for.
   *
   * @param command the command
   */
  private async tell(command: CommandLong): Promise<void> {
    try {
      await this.conn.send(command)
    } catch {
      // the connection closed: there is nobody to tell
    }
  }

  /**
   * Its state, when it changed since the last time it was taken.
   *
   * @returns the state, or null
   */
  takeChanged(): VehicleState | null {
    const { changed } = this
    this.changed = false

    return changed ? this.known : null
  }

  /**
   * Asks the vehicle for its telemetry (all streams at one rate, ATTITUDE at its own), and to say its banner again (its
   * firmware, board and frame: ArduPilot sends them as STATUSTEXT on MAV_CMD_DO_SEND_BANNER). Nothing waits for answers: a
   * vehicle that doesn't know a command says so; a connection that closed meanwhile is left alone.
   *
   * @param banner whether to ask for the banner
   */
  async start(banner = true): Promise<void> {
    const target = this.target()
    const asks = [...streamRequests(target, this.options.rates), ...this.asks(target, banner)]
    try {
      for (const ask of asks) {
        // eslint-disable-next-line no-await-in-loop -- one after the other, in this order
        await this.conn.send(ask)
      }
    } catch {
      // the connection closed: there is nobody to ask
    }
  }

  /**
   * The commands a start sends: the rate of ATTITUDE, when it has its own, and the banner.
   *
   * @param target the vehicle
   * @param banner whether to ask for the banner
   * @returns the commands
   */
  private asks(target: Target, banner: boolean): CommandLong[] {
    const { attitude } = this.options.rates

    return [
      ...attitude > 0 ? [commandTo(target, MavCmd.SET_MESSAGE_INTERVAL, [Attitude.MSG_ID, 1e6 / attitude])] : [],
      ...banner ? [commandTo(target, ArdupilotmegaMavCmd.DO_SEND_BANNER)] : [],
    ]
  }

  /** Stops following it. */
  stop(): void {
    this.watchdog.stop()
    this.params.stop()
  }
}
