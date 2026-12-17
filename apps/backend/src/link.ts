// The link: opens a byte stream (the simulator, UDP, TCP or a serial port), runs a MAVLink connection over it, waits to hear a
// vehicle, then follows every vehicle heard on it (a session per system id: session.ts; ground stations and components that
// aren't autopilots are not vehicles). The first vehicle heard is selected; the UI may select another (`select`), and the
// requests act on the selected one unless they name one. The link tells the UI: its state when it changes (as it is for the
// selected vehicle: `lost` when that one stops being heard), the vehicles heard, each vehicle's state at most `STATE_HZ` times a
// second (the reactive path), every message as it arrives, and the frame of the frame path (attitude, position and HUD of
// every vehicle, as ATTITUDE, GLOBAL_POSITION_INT and VFR_HUD arrive, sent at most FRAME_HZ times a second).
import type {
  ControlOutcome, LinkSettings, LinkState, LinkTarget, TelemetryRates, VehicleList, VehicleMessage,
} from '@flight-deck/contract'
import { CountedStream } from './countedStream'
import { Heard, NotHeardError } from './heard'
import { STATE_HZ } from '@flight-deck/contract'
import {
  Attitude, type ByteStream, GlobalPositionInt, Heartbeat, MavAutopilot, MavLinkConnection,
  MavLinkProtocolV2, MavType, Radio, RadioStatus, type Received, VfrHud,
} from '@flight-deck/mavlink'
import { FRAME_HZ, type FramePart, FrameWriter } from '@flight-deck/telemetry'
import {
  type ControlResult, HeartbeatSender, type StatusMessage, StatusTextReader, type Target, type VehicleControl, type VehicleState,
  emptyState,
} from '@flight-deck/vehicle'
import type { ParamsListener, VehicleParams } from './params'
import { ATTITUDE_HZ, VehicleSession } from './session'

/** What Flight Deck sends as: the ground station ArduPilot listens to unless told otherwise (MAV_GCS_SYSID), for its failsafe. */
const GCS_SYSTEM = 255
const GCS_COMPONENT = 190

/** Opens a byte stream to a target. */
export type StreamOpener = (target: LinkTarget) => Promise<ByteStream>

/** Who hears what the link has to say. */
export interface LinkListener {
  /** The link changed. */
  state(state: LinkState): void
  /** A vehicle's state changed (at most `STATE_HZ` times a second per vehicle). */
  vehicle(state: VehicleState, system: number): void
  /** A message from a vehicle. */
  message(message: VehicleMessage): void
  /** The selected vehicle's parameters changed state or values (optional: tests leave it out). */
  params?: ParamsListener
  /** The vehicles heard changed, or another was selected (optional: tests leave it out). */
  vehicles?(list: VehicleList): void
  /** The frame of the frame path changed (optional: tests leave it out). */
  frame?(frame: Float64Array): void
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
  /** How long a connection that ended by itself is tried again, as a vehicle's does that reboots (ms; 0: not at all). */
  reconnectMs?: number
  /** How often each vehicle is asked for ATTITUDE (Hz; 0 leaves it to the streams). */
  attitudeHz?: number
}

/** A parameters listener that hears nothing. */
const QUIET_PARAMS: ParamsListener = { state: () => undefined, changed: () => undefined }

/** The connections that end when the vehicle reboots, and can be made again. */
const ENDING = new Set<LinkTarget['kind']>(['serial', 'tcp'])

/** How long is waited before a connection is tried again (ms). */
const RETRY_MS = 1000

/** How often what comes and goes is counted (ms). */
const MEASURE_MS = 2000

/** How many messages are kept per vehicle. */
export const MESSAGES_KEPT = 500

/** The messages whose values go to the frame path, and the part of the frame each writes. */
const FRAME_PARTS = new Map<number, FramePart>([
  [Attitude.MSG_ID, 'attitude'], [GlobalPositionInt.MSG_ID, 'position'], [VfrHud.MSG_ID, 'hud'],
])

/** An open connection and what runs on it. */
interface Running {
  conn: MavLinkConnection
  target: LinkTarget
  beats: HeartbeatSender
  texts: StatusTextReader
  listener: number
  timers: ReturnType<typeof setInterval>[]
}

/**
 * Whether a message is a radio's own (it speaks for itself: what it says is of the link to the selected vehicle).
 *
 * @param r the message received
 * @returns true when it is
 */
function isRadio(r: Received): boolean {
  return r.message instanceof RadioStatus || r.message instanceof Radio
}

/**
 * Whether a message is a vehicle's heartbeat: an autopilot's, not a ground station's (nor our own echo) or another component's
 * (a gimbal, a companion computer).
 *
 * @param r the message received
 * @returns true for a vehicle's
 */
function vehicleHeartbeat(r: Received): boolean {
  const m = r.message

  return m instanceof Heartbeat && m.type !== MavType.GCS && m.autopilot !== MavAutopilot.INVALID && r.packet.header.sysid !== 255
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
 * Waits for a promise to settle, whichever way.
 *
 * @param promise the promise
 */
async function settled(promise: Promise<unknown>): Promise<void> {
  try {
    await promise
  } catch {
    // how it ended doesn't matter here
  }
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

/**
 * A link that failed: why, and what came instead of a vehicle when none was heard.
 *
 * @param target where it went
 * @param error why
 * @returns the link
 */
function failedLink(target: LinkTarget, error: unknown): LinkState {
  const heard = error instanceof NotHeardError ? { heard: error.heard } : {}

  return { kind: 'failed', target, error: errorText(error), ...heard }
}

/** The link, and the vehicles on it. */
export class VehicleLink {
  private current: LinkState = { kind: 'disconnected' }
  private running: Running | null = null
  private readonly sessions = new Map<number, VehicleSession>()
  private selected: number | null = null
  private kept: VehicleMessage[] = []
  private readonly frames: FrameWriter
  private readonly options: Required<LinkOptions>
  private readonly rates: TelemetryRates
  private readOnly = false
  /** Counts the connections made and dropped: one that is made anew is left when there is another. */
  private turn = 0

  /**
   * A link, not connected.
   *
   * @param open opens a stream to a target
   * @param listener who hears what the link has to say
   * @param options how it works
   */
  constructor(private readonly open: StreamOpener, private readonly listener: LinkListener, options: LinkOptions = {}) {
    this.options = {
      heardWithinMs: 5000, clock: Date.now, lostAfterMs: 5000, watchEveryMs: 500, attitudeHz: ATTITUDE_HZ,
      reconnectMs: 0, ...options,
    }
    this.rates = { all: STATE_HZ, attitude: this.options.attitudeHz }
    this.frames = new FrameWriter(this.options.clock)
  }

  /**
   * Sets how often the vehicles are asked for their telemetry; those heard already are asked again.
   *
   * @param rates how often
   * @returns the rates as they are limited
   */
  setRates(rates: TelemetryRates): TelemetryRates {
    const before = JSON.stringify(this.rates)
    const { all, attitude, ...others } = rates
    this.rates.all = Math.min(50, Math.max(1, Math.round(all)))
    this.rates.attitude = Math.min(100, Math.max(0, Math.round(attitude)))
    Object.entries(others).forEach(([name, hz]) => {
      this.rates[name as keyof typeof others] = Math.min(50, Math.max(0, Math.round(hz)))
    })

    if (JSON.stringify(this.rates) !== before) {
      this.sessions.forEach(session => void session.start(false))
    }

    return { ...this.rates }
  }

  /**
   * Asks the vehicles for their telemetry again.
   *
   * @returns done, or why not
   */
  askAgain(): ControlOutcome {
    if (this.sessions.size === 0 || this.readOnly) {
      return { ok: false, reasonKey: this.readOnly ? 'vehicle.readOnly' : 'vehicle.notConnected' }
    }
    this.sessions.forEach(session => void session.start())

    return { ok: true }
  }

  /**
   * Sets how links are made.
   *
   * @param settings how
   */
  configure(settings: Pick<LinkSettings, 'waitSeconds' | 'readOnly'>): void {
    this.readOnly = settings.readOnly
    this.options.heardWithinMs = Math.min(300, Math.max(1, settings.waitSeconds)) * 1000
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
   * What is known of a vehicle.
   *
   * @param system its system id (default: the selected vehicle's)
   * @returns its state (empty without it)
   */
  vehicle(system?: number): VehicleState {
    return this.session(system)?.state() ?? emptyState()
  }

  /**
   * The vehicles heard, and the selected one.
   *
   * @returns them
   */
  vehicles(): VehicleList {
    const vehicles = [...this.sessions.values()].map(s => ({ system: s.system, type: s.type, lost: s.lost() }))

    return { selected: this.selected, vehicles }
  }

  /**
   * A vehicle's messages received on this link, oldest first.
   *
   * @param system its system id (default: the selected vehicle's)
   * @returns a copy of the list
   */
  messages(system?: number): VehicleMessage[] {
    const from = system ?? this.selected

    return this.kept.filter(m => m.system === from)
  }

  /**
   * Selects the vehicle the requests act on: the link's state becomes that vehicle's, and its state is sent at once.
   *
   * @param system its system id
   * @returns done, or why not (a vehicle not heard on this link)
   */
  select(system: number): ControlOutcome {
    const session = this.sessions.get(system)
    if (session === undefined || this.running === null) {
      return { ok: false, reasonKey: 'vehicle.unknown', reasonParams: { system } }
    }
    this.selected = system
    this.tellVehicles()
    this.change(this.linkOf(session, this.running.target))
    this.listener.vehicle(session.state(), system)

    return { ok: true }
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

    const { turn } = this
    try {
      return await this.make(target)
    } catch (error) {
      return turn === this.turn ? this.change(failedLink(target, error)) : this.current
    }
  }

  /**
   * Makes a connection; throws when it can't be made, or no vehicle is heard.
   *
   * @param target where the vehicle is
   * @returns the link once a vehicle is heard
   */
  private async make(target: LinkTarget): Promise<LinkState> {
    const { turn } = this
    const stream = new CountedStream(await this.open(target), () => this.readOnly)
    const conn = new MavLinkConnection(stream, {
      protocol: new MavLinkProtocolV2(GCS_SYSTEM, GCS_COMPONENT),
    })
    if (turn !== this.turn) {
      // (it was dropped, or another made, while it opened)
      await conn.close()

      return this.current
    }

    return this.listen(conn, target, stream)
  }

  /**
   * Makes a connection again that ended by itself: the vehicle may have rebooted.
   *
   * @param target where the vehicle is
   * @param error why it ended
   */
  private async remake(target: LinkTarget, error: string): Promise<void> {
    this.turn += 1
    const { turn } = this
    const until = this.options.clock() + this.options.reconnectMs
    this.change({ kind: 'connecting', target })

    let done = false
    while (!done && this.options.clock() < until) {
      // eslint-disable-next-line no-await-in-loop -- one try after the other
      done = await this.tried(target, turn)
    }

    if (!done) {
      this.change({ kind: 'failed', target, error, ended: true })
    }
  }

  /**
   * Tries to make a connection again, after a while.
   *
   * @param target where the vehicle is
   * @param turn the connection that is made
   * @returns whether there is nothing more to try
   */
  private async tried(target: LinkTarget, turn: number): Promise<boolean> {
    await new Promise(resolve => {
      setTimeout(resolve, RETRY_MS)
    })

    try {
      if (turn === this.turn) {
        await this.make(target)
      }

      return true
    } catch {
      return turn !== this.turn
    }
  }

  /**
   * Drops the link.
   *
   * @returns the link, disconnected
   */
  async disconnect(): Promise<LinkState> {
    const { running } = this
    this.turn += 1

    if (running !== null) {
      this.stopRunning(running)
      await running.conn.close()
    }
    this.kept = []

    return this.current.kind === 'disconnected' ? this.current : this.change({ kind: 'disconnected' })
  }

  /**
   * A vehicle's parameters.
   *
   * @param system its system id (default: the selected vehicle's)
   * @returns them, or null when there's no such vehicle
   */
  params(system?: number): VehicleParams | null {
    return this.session(system)?.params ?? null
  }

  /**
   * The connection to a vehicle and its address, for the requests that talk to it themselves (the calibrations).
   *
   * @param system its system id (default: the selected vehicle's)
   * @returns them, or null when there's no such vehicle
   */
  connection(system?: number): { conn: MavLinkConnection, target: Target } | null {
    const session = this.session(system)

    return session === null ? null : { conn: session.conn, target: session.target() }
  }

  /**
   * Runs a command on a vehicle.
   *
   * @param command what to do with its controls
   * @param system its system id (default: the selected vehicle's)
   * @returns how it ended
   */
  async control(command: (control: VehicleControl) => Promise<ControlResult>, system?: number): Promise<ControlOutcome> {
    const session = this.session(system)
    if (session === null || this.readOnly) {
      return { ok: false, reasonKey: session === null ? 'vehicle.notConnected' : 'vehicle.readOnly' }
    }

    return outcomeOf(await command(session.control))
  }

  /**
   * A vehicle's session.
   *
   * @param system its system id (default: the selected vehicle's)
   * @returns the session, or null
   */
  private session(system?: number): VehicleSession | null {
    return this.sessions.get(system ?? this.selected ?? 0) ?? null
  }

  /**
   * Waits for a vehicle's first heartbeat, noting what comes meanwhile.
   *
   * @param conn the connection
   * @param stream its stream
   * @returns the heartbeat, or what came instead when none did in time
   */
  private async firstHeartbeat(conn: MavLinkConnection, stream: CountedStream): Promise<Received | NotHeardError> {
    const heard = new Heard()
    stream.tap = bytes => heard.take(bytes)
    const listening = conn.on(() => heard.frame())
    const first = await conn.waitFor(vehicleHeartbeat, this.options.heardWithinMs)
    stream.tap = null
    conn.off(listening)

    return first ?? new NotHeardError(heard.now())
  }

  /**
   * Runs the connection and waits for a vehicle; selects it, and follows it and every other vehicle heard.
   *
   * @param conn the connection
   * @param target where it goes
   * @param stream its stream
   * @returns the link
   */
  private async listen(conn: MavLinkConnection, target: LinkTarget, stream: CountedStream): Promise<LinkState> {
    const done = conn.run()
    const running = this.start(conn, target, stream)
    const first = await this.firstHeartbeat(conn, stream)
    if (this.running !== running) {
      return this.current
    }
    if (first instanceof NotHeardError) {
      this.stopRunning(running)
      await conn.close()
      await settled(done)

      throw first
    }
    this.selected = first.packet.header.sysid

    if (!this.sessions.has(this.selected)) {
      this.discover(first)
    }
    this.tellVehicles()
    void this.endWith(running, done)

    return this.change({ kind: 'connected', target, system: this.selected })
  }

  /**
   * Starts what runs on a connection: our heartbeat, the listener that finds and follows the vehicles, the messages, and the
   * timers that send the vehicles' states and the frame.
   *
   * @param conn the connection
   * @param target where it goes
   * @param stream its stream
   * @returns what runs
   */
  private start(conn: MavLinkConnection, target: LinkTarget, stream: CountedStream): Running {
    const since = this.options.clock()
    const beats = new HeartbeatSender(conn)
    beats.start()
    const texts = new StatusTextReader(conn)
    texts.onMessage(m => this.heard(m))
    const listener = conn.on(r => this.received(r))
    const timers = [
      setInterval(() => this.sendStates(), 1000 / STATE_HZ),
      setInterval(() => this.sendFrame(), 1000 / FRAME_HZ),
      setInterval(() => this.measure(stream, since), MEASURE_MS),
    ]
    this.running = { conn, target, beats, texts, listener, timers }

    return this.running
  }

  /**
   * Stops what runs on a connection, and forgets its vehicles.
   *
   * @param running what runs
   */
  private stopRunning(running: Running): void {
    this.running = null
    running.timers.forEach(timer => clearInterval(timer))
    running.conn.off(running.listener)
    running.texts.stop()
    running.beats.stop()
    this.sessions.forEach(session => session.stop())
    this.sessions.clear()
    this.selected = null
    this.frames.clear()
    this.sendFrame()
    this.tellVehicles()
  }

  /**
   * Ends the link when its connection ends by itself (the port closed or failed: a cable pulled, a reboot): it is made again for
   * a while, else the link `failed`, with why.
   * A connection ended by `disconnect` or `connect` isn't this link's any more, and is left alone.
   *
   * @param running what runs on the connection
   * @param done the connection's run
   */
  private async endWith(running: Running, done: Promise<void>): Promise<void> {
    let error = 'The connection closed'
    try {
      await done
    } catch (thrown) {
      error = errorText(thrown)
    }

    if (this.running === running) {
      this.stopRunning(running)
      await this.ended(running.target, error)
    }
  }

  /**
   * A connection ended by itself: it is made again when that may help.
   *
   * @param target where it went
   * @param error why it ended
   */
  private async ended(target: LinkTarget, error: string): Promise<void> {
    if (ENDING.has(target.kind) && this.options.reconnectMs > 0) {
      await this.remake(target, error)
    } else {
      this.change({ kind: 'failed', target, error, ended: true })
    }
  }

  /**
   * Takes a message: a vehicle's state changes with it (a vehicle heard for the first time gets a session), and the frame with
   * the messages of the frame path.
   *
   * @param r the message received
   */
  private received(r: Received): void {
    const { header } = r.packet
    const session = isRadio(r) ? this.session() : this.sessions.get(header.sysid) ?? this.discover(r)
    if (session !== null) {
      this.take(session, r)
    }
  }

  /**
   * Takes a message of a vehicle's, or of the radio to it.
   *
   * @param session the vehicle's session
   * @param r the message received
   */
  private take(session: VehicleSession, r: Received): void {
    const { header } = r.packet
    if (header.sysid === session.system) {
      session.count(header)
    }
    if (r.message !== null) {
      this.toFrame(session.system, session.apply(r.message), FRAME_PARTS.get(header.msgid))
    }
  }

  /**
   * Writes a part of a vehicle's state to the frame.
   *
   * @param system the vehicle's system id
   * @param state its state
   * @param part the part, if the message was one of the frame path's
   */
  private toFrame(system: number, state: VehicleState, part: FramePart | undefined): void {
    if (part === undefined) {
      return
    }
    const values = state[part]
    if (values !== null) {
      this.frames.write(system, part, values)
    }
  }

  /**
   * A session for a vehicle heard for the first time (its heartbeat), started: it asks the vehicle for its telemetry.
   *
   * @param r the message received
   * @returns the session, or null when the message is not a vehicle's heartbeat
   */
  private discover(r: Received): VehicleSession | null {
    if (this.running === null || !vehicleHeartbeat(r)) {
      return null
    }
    const system = r.packet.header.sysid
    const { clock, lostAfterMs, watchEveryMs } = this.options
    const session = new VehicleSession({ conn: this.running.conn, system, type: (r.message as Heartbeat).type }, {
      lost: () => this.lostChanged(system),
      back: () => this.lostChanged(system),
      params: this.paramsOf(system),
    }, { clock, lostAfterMs, watchEveryMs, rates: this.rates })
    this.sessions.set(system, session)
    void session.start()
    this.tellVehicles()

    return session
  }

  /**
   * What a vehicle's parameters tell, passed on while it is the selected one.
   *
   * @param system the vehicle's system id
   * @returns the listener
   */
  private paramsOf(system: number): ParamsListener {
    const to = (): ParamsListener => (this.selected === system ? this.listener.params ?? QUIET_PARAMS : QUIET_PARAMS)

    return { state: state => to().state(state), changed: entries => to().changed(entries) }
  }

  /**
   * A vehicle stopped being heard, or is heard again: the list says so, and the link when it is the selected one.
   *
   * @param system the vehicle's system id
   */
  private lostChanged(system: number): void {
    this.tellVehicles()
    const session = system === this.selected ? this.sessions.get(system) : undefined
    if (session !== undefined && this.running !== null) {
      this.change(this.linkOf(session, this.running.target))
    }
  }

  /**
   * The link as it is for a vehicle.
   *
   * @param session the vehicle's session
   * @param target where the link goes
   * @returns `lost` when it isn't heard, else `connected`
   */
  private linkOf(session: VehicleSession, target: LinkTarget): LinkState {
    const { system } = session

    return session.lost() ? { kind: 'lost', target, system, since: session.lostSince() } : { kind: 'connected', target, system }
  }

  /** Sends the state of every vehicle whose state changed (the reactive path). */
  private sendStates(): void {
    for (const session of this.sessions.values()) {
      const state = session.takeChanged()
      if (state !== null) {
        this.listener.vehicle(state, session.system)
      }
    }
  }

  /** Sends the frame, when it changed (the frame path). */
  private sendFrame(): void {
    const frame = this.frames.take()
    if (frame !== null) {
      this.listener.frame?.(frame)
    }
  }

  /**
   * Notes how much comes and goes, for the selected vehicle.
   *
   * @param stream the link's stream
   * @param since when the link was made (ms)
   */
  private measure(stream: CountedStream, since: number): void {
    const rate = 1000 / MEASURE_MS
    this.session()?.note({
      linkIn: stream.came * rate, linkOut: stream.sent * rate, linkTime: Math.round((this.options.clock() - since) / 1000),
    })
    stream.came = 0
    stream.sent = 0
  }

  /** Tells the vehicles heard, and the selected one. */
  private tellVehicles(): void {
    this.listener.vehicles?.(this.vehicles())
  }

  /**
   * Keeps a message and sends it on.
   *
   * @param m the message
   */
  private heard(m: StatusMessage): void {
    const message: VehicleMessage = { system: m.system, at: this.options.clock(), severity: m.severity, text: m.text }
    this.kept = [...this.kept.slice(1 - MESSAGES_KEPT * Math.max(1, this.sessions.size)), message]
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
