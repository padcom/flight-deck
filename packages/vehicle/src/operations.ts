// Operations: small classes over a MavLinkConnection, each doing one job of a ground station (heartbeats, vehicle
// discovery, parameter list/read/write, commands). They listen through `conn.on`/`waitFor`, so `conn.run()` must be
// running.
import {
  AutopilotVersion, CommandAck, CommandInt, CommandLong, Heartbeat, MavAutopilot, MavCmd, MavLinkError, MavResult, MavState,
  MavType, ParamRequestList, ParamRequestRead, ParamSet, ParamValue, delay,
  type MavLinkConnection, type MavLinkData, type Received,
} from '@flight-deck/mavlink'
import { type ParamEncoding, type TypedParamValue, decodeParam, encodeParam, sameParam } from './params'

/** Which system and component an operation talks to (component 0: any component of the system). */
export interface Target {
  /** The system id. */
  system: number
  /** The component id (0: any). */
  component: number
}

/**
 * Whether a message came from the target.
 *
 * @param r the message
 * @param t the target
 * @returns true when it did
 */
export function from(r: Received, t: Target): boolean {
  return r.packet.header.sysid === t.system && (t.component === 0 || r.packet.header.compid === t.component)
}

/**
 * Throws an `ABORTED` MavLinkError when the signal has aborted.
 *
 * @param signal the signal
 * @param what what is cancelled
 */
export function checkAborted(signal: AbortSignal | null, what: string): void {
  if (signal?.aborted) {
    throw new MavLinkError('ABORTED', `${what}: cancelled`)
  }
}

/**
 * Sends a message, ignoring a failure (a link that's gone is noticed elsewhere).
 *
 * @param conn the connection
 * @param m the message
 */
async function sendQuietly(conn: MavLinkConnection, m: MavLinkData): Promise<void> {
  try {
    await conn.send(m)
  } catch {
    // the link is gone: the connection's reader ends
  }
}

/** Sends HEARTBEAT every `intervalMs` (1 s by default) as a ground station, so autopilots know someone is listening. */
export class HeartbeatSender {
  /** The MAV_TYPE sent. */
  type: number = MavType.GCS
  /** The MAV_AUTOPILOT sent. */
  autopilot: number = MavAutopilot.INVALID
  private timer?: ReturnType<typeof setInterval>

  /**
   * A sender.
   *
   * @param conn the connection
   * @param intervalMs how often
   */
  constructor(private readonly conn: MavLinkConnection, private readonly intervalMs = 1000) {}

  /** One HEARTBEAT now, then every interval. */
  start(): void {
    this.beat()
    this.timer = setInterval(() => this.beat(), this.intervalMs)
  }

  /** Stops sending. */
  stop(): void {
    clearInterval(this.timer)
    delete this.timer
  }

  /** Sends one HEARTBEAT. */
  private beat(): void {
    const h = new Heartbeat()
    h.type = this.type
    h.autopilot = this.autopilot
    h.systemStatus = MavState.ACTIVE
    h.mavlinkVersion = 3
    void sendQuietly(this.conn, h)
  }
}

/** A system and component seen sending heartbeats. */
export class Vehicle {
  /** Its MAV_TYPE. */
  type = 0
  /** Its MAV_AUTOPILOT. */
  autopilot = 0
  /** When its last heartbeat arrived (ms since 1970). */
  lastSeen = 0

  /**
   * A vehicle.
   *
   * @param sysid its system id
   * @param compid its component id
   */
  constructor(readonly sysid: number, readonly compid: number) {}
}

/** Keeps track of who sends heartbeats. */
export class VehicleDiscovery {
  private readonly found = new Map<number, Vehicle>()
  private readonly listener: number

  /**
   * Starts listening.
   *
   * @param conn the connection
   */
  constructor(private readonly conn: MavLinkConnection) {
    this.listener = conn.on(r => this.seen(r))
  }

  /**
   * Takes note of a heartbeat.
   *
   * @param r a message
   */
  private seen(r: Received): void {
    const m = r.message
    if (m instanceof Heartbeat) {
      const { sysid, compid } = r.packet.header
      const key = sysid * 256 + compid
      const vehicle = this.found.get(key) ?? new Vehicle(sysid, compid)
      this.found.set(key, vehicle)
      vehicle.type = m.type
      vehicle.autopilot = m.autopilot
      vehicle.lastSeen = Date.now()
    }
  }

  /**
   * Everyone seen so far (ground stations included), in order of system then component id.
   *
   * @returns the vehicles
   */
  vehicles(): Vehicle[] {
    return [...this.found.keys()].sort((a, b) => a - b).map(k => this.found.get(k)!)
  }

  /** Stops listening. */
  stop(): void {
    this.conn.off(this.listener)
  }
}

/** A parameter as the autopilot reported it. */
export interface Param {
  /** Its name. */
  id: string
  /** Its place in the list (65535 when the autopilot doesn't say). */
  index: number
  /** Its value. */
  value: TypedParamValue
}

/** A downloaded parameter list. */
export interface ParamListResult {
  /** By index; the ones still missing aren't there. */
  params: Param[]
  /** How many the autopilot says it has. */
  count: number
  /** Indexes that never arrived, even after asking for each again. */
  missing: number[]
  /** Whether every parameter arrived. */
  complete: boolean
}

/** How the parameter and command operations wait and retry. */
export interface ParamOptions {
  /** How long a quiet link means the autopilot has sent all it will (default 1000 ms). */
  quietMs?: number
  /** How long to wait for one reply (default 1000 ms). */
  timeoutMs?: number
  /** How many times to ask again (default 3). */
  retries?: number
  /** For the parameter list: read it by index rather than asking for the list (default false). */
  byIndex?: boolean
  /** Cancels the operation: it fails with an `ABORTED` MavLinkError (a disconnect, a closed window). */
  signal?: AbortSignal | null
}

/** The interval between the replies to reads by index (µs). */
const FAST_REPLIES_US = 10_000

/** How many parameters are asked for by index at once. */
const READS_AT_ONCE = 10

/** The options with their defaults. */
type Settled = Required<ParamOptions>

/**
 * The options with their defaults filled in.
 *
 * @param options the options
 * @returns every option
 */
export function settle(options: ParamOptions): Settled {
  return { quietMs: 1000, timeoutMs: 1000, retries: 3, byIndex: false, signal: null, ...options }
}

/**
 * A PARAM_VALUE as a parameter.
 *
 * @param m the message
 * @param encoding how the autopilot encodes integers
 * @returns the parameter
 */
function paramOf(m: ParamValue, encoding: ParamEncoding): Param {
  return { id: m.paramId, index: m.paramIndex, value: decodeParam(m.paramValue, m.paramType, encoding) }
}

/**
 * Whether a message is the PARAM_VALUE of `id` from the target.
 *
 * @param r the message
 * @param target the target
 * @param id the parameter
 * @returns true when it is
 */
function isValueOf(r: Received, target: Target, id: string): boolean {
  return r.message instanceof ParamValue && from(r, target) && r.message.paramId === id
}

/**
 * Downloads the whole parameter list: PARAM_REQUEST_LIST, then PARAM_REQUEST_READ by index for whatever didn't arrive, a
 * few rounds. A list that stays incomplete says so (`complete`, `missing`) rather than pretending.
 */
export class ParamList {
  private readonly options: Settled
  private readonly received = new Map<number, Param>()
  private count = -1
  private lastArrival = 0
  /**
   * Called with how many parameters have arrived and how many the autopilot says it has, each time a new one arrives
   * (set it before `run`). A callback that throws ends `run` with that error.
   *
   * @returns nothing (what it returns is ignored)
   */
  progress: (received: number, count: number) => void = () => undefined
  /** The first error the `progress` callback threw: `run` stops and throws it. */
  private callbackError: Error | null = null

  /**
   * A download.
   *
   * @param conn the connection
   * @param target the autopilot
   * @param encoding how it encodes integers
   * @param options how to wait and retry
   */
  constructor(
    private readonly conn: MavLinkConnection,
    private readonly target: Target,
    private readonly encoding: ParamEncoding,
    options: ParamOptions = {},
  ) {
    this.options = settle(options)
  }

  /**
   * Downloads the list.
   *
   * @returns what arrived
   */
  async run(): Promise<ParamListResult> {
    const listener = this.conn.on(r => this.arrived(r))
    try {
      await this.pace(FAST_REPLIES_US)
      await this.ask()
    } finally {
      // Whatever ends the download (a cancel, a callback that threw): the listener goes with it.
      this.conn.off(listener)
      await this.pace(0)
    }
    const count = Math.max(this.count, 0)
    const params = Array.from({ length: count }, (_, i) => this.received.get(i)).filter(p => p !== undefined)
    const missing = this.missing()

    return { params, count, missing, complete: this.count >= 0 && missing.length === 0 }
  }

  /** The request for the list (unless it goes by index), and the requests for what did not arrive, a few rounds. */
  private async ask(): Promise<void> {
    await this.begin()

    for (let round = 0; round < this.options.retries && this.missing().length > 0; round++) {
      checkAborted(this.options.signal, 'the parameter list')
      // eslint-disable-next-line no-await-in-loop -- one round after the other
      await this.askAgain(this.missing())
    }
  }

  /**
   * For a list read by index: asks for the replies to come at an interval (ArduPilot sends those waiting a few at a time, by
   * default ten times a second or less). It lasts until the autopilot restarts at most; nobody waits for the answer.
   *
   * @param intervalUs the interval (µs; 0: the default)
   */
  private async pace(intervalUs: number): Promise<void> {
    if (this.options.byIndex) {
      const { system: targetSystem, component: targetComponent } = this.target
      await sendQuietly(this.conn, Object.assign(new CommandLong(), {
        targetSystem, targetComponent, command: MavCmd.SET_MESSAGE_INTERVAL, param1: ParamValue.MSG_ID, param2: intervalUs,
      }))
    }
  }

  /** Learns how many there are, by index when asked to, else (or when that is not answered) with the list. */
  private async begin(): Promise<void> {
    if (this.options.byIndex) {
      await this.learnCount()
    }

    if (this.count < 0) {
      await this.askList()
      await this.learnCount()
    }
  }

  /** Asks for the list, then waits for a quiet link. */
  private async askList(): Promise<void> {
    const request = new ParamRequestList()
    request.targetSystem = this.target.system
    request.targetComponent = this.target.component
    this.lastArrival = Date.now()
    await this.conn.send(request)
    await this.quiet()
  }

  /** Asks for the first parameter, whose answer says how many there are, until that is known or the tries are over. */
  private async learnCount(): Promise<void> {
    for (let attempt = 0; attempt <= this.options.retries && this.count < 0; attempt++) {
      // eslint-disable-next-line no-await-in-loop -- one try after the other
      await this.askFew([0])
    }
  }

  /**
   * Asks for each missing parameter by index, a few at a time (ArduPilot's queue holds 20 and drops the rest), until none of a
   * few is answered.
   *
   * @param missing the indexes
   */
  private async askAgain(missing: number[]): Promise<void> {
    let answered = true
    for (let at = 0; at < missing.length && answered; at += READS_AT_ONCE) {
      const few = missing.slice(at, at + READS_AT_ONCE)
      // eslint-disable-next-line no-await-in-loop -- a few after the other
      await this.askFew(few)
      answered = this.arrivedOf(few) > 0
    }
  }

  /**
   * Asks for a few parameters by index, then waits until they are there or nothing arrived for `quietMs`.
   *
   * @param few the indexes
   */
  private async askFew(few: number[]): Promise<void> {
    for (const paramIndex of few) {
      const { system: targetSystem, component: targetComponent } = this.target
      // eslint-disable-next-line no-await-in-loop -- one request after the other
      await this.conn.send(Object.assign(new ParamRequestRead(), { targetSystem, targetComponent, paramIndex }))
    }
    this.lastArrival = Date.now()

    while (this.spokeLately() && this.arrivedOf(few) < few.length) {
      checkAborted(this.options.signal, 'the parameter list')
      // eslint-disable-next-line no-await-in-loop -- one look after the other
      await delay(5)
    }
    this.checkEnded()
  }

  /**
   * How many of some parameters have arrived.
   *
   * @param indexes the indexes
   * @returns how many
   */
  private arrivedOf(indexes: number[]): number {
    return indexes.filter(i => this.received.has(i)).length
  }

  /** Tells the callback that a parameter has arrived; what it throws is kept for `quiet` to throw. */
  private report(): void {
    try {
      this.progress(this.received.size, this.count)
    } catch (error) {
      this.callbackError ??= error instanceof Error ? error : new Error(String(error))
    }
  }

  /**
   * Takes a PARAM_VALUE from the target.
   *
   * @param r a message
   */
  private arrived(r: Received): void {
    const m = r.message
    if (m instanceof ParamValue && from(r, this.target)) {
      this.count = m.paramCount
      this.lastArrival = Date.now()
      this.store(m)
    }
  }

  /**
   * Stores a parameter of the list, telling the callback when it's new.
   *
   * @param m the PARAM_VALUE
   */
  private store(m: ParamValue): void {
    const i = m.paramIndex
    if (i < this.count) {
      const isNew = !this.received.has(i)
      this.received.set(i, paramOf(m, this.encoding))

      if (isNew) {
        this.report()
      }
    }
  }

  /**
   * Indexes not received yet (while the count is unknown: none).
   *
   * @returns the indexes
   */
  private missing(): number[] {
    return Array.from({ length: Math.max(this.count, 0) }, (_, i) => i).filter(i => !this.received.has(i))
  }

  /**
   * Whether to keep waiting: the link spoke lately, something is still missing, and the callback hasn't failed.
   *
   * @returns true to wait on
   */
  private waiting(): boolean {
    return this.spokeLately() && (this.count < 0 || this.missing().length > 0)
  }

  /**
   * Whether a parameter arrived lately, and the callback hasn't failed.
   *
   * @returns true when it did
   */
  private spokeLately(): boolean {
    return Date.now() - this.lastArrival < this.options.quietMs && this.callbackError === null
  }

  /** Throws when the download was cancelled, or the callback threw. */
  private checkEnded(): void {
    checkAborted(this.options.signal, 'the parameter list')

    if (this.callbackError !== null) {
      throw this.callbackError
    }
  }

  /** Until nothing arrived for `quietMs`, or everything has. */
  private async quiet(): Promise<void> {
    const step = Math.max(this.options.quietMs / 10, 5)
    while (this.waiting()) {
      checkAborted(this.options.signal, 'the parameter list')
      // eslint-disable-next-line no-await-in-loop -- one look after the other
      await delay(step)
    }
    this.checkEnded()
  }
}

/**
 * Whether a reply ends an exchange.
 *
 * @param r the reply, or null when none came
 * @param settles whether a reply ends it
 * @returns true when it does
 */
function settled(r: Received | null, settles: (r: Received) => boolean): r is Received {
  return r !== null && settles(r)
}

/** What a request-reply exchange needs: where to send, how long to wait, and how often to try. */
abstract class Exchange {
  protected readonly options: Settled

  /**
   * An exchange.
   *
   * @param conn the connection
   * @param target the autopilot
   * @param options how to wait and retry
   */
  constructor(protected readonly conn: MavLinkConnection, protected readonly target: Target, options: ParamOptions = {}) {
    this.options = settle(options)
  }

  /**
   * Sends what `make` builds and waits for the reply `accept` takes, trying again on a timeout.
   *
   * @param what what is done, for errors
   * @param accept which reply counts
   * @param make the request (told which attempt it is)
   * @param settles whether a reply ends the exchange (one that doesn't is the signal to ask again)
   * @returns the reply, or null when none came
   */
  protected async ask(
    what: string,
    accept: (r: Received) => boolean,
    make: (attempt: number) => MavLinkData,
    settles: (r: Received) => boolean = () => true,
  ): Promise<Received | null> {
    for (let attempt = 0; attempt <= this.options.retries; attempt++) {
      checkAborted(this.options.signal, what)
      const reply = this.conn.waitFor(accept, this.options.timeoutMs, this.options.signal)
      // eslint-disable-next-line no-await-in-loop -- one try after the other
      await this.conn.send(make(attempt))
      // eslint-disable-next-line no-await-in-loop -- one try after the other
      const r = await reply
      if (settled(r, settles)) {
        return r
      }
    }
    checkAborted(this.options.signal, what)

    return null
  }
}

/** Reads one parameter by name, asking again on a timeout. */
export class ParamRead extends Exchange {
  /**
   * A reader.
   *
   * @param conn the connection
   * @param target the autopilot
   * @param encoding how it encodes integers
   * @param options how to wait and retry
   */
  constructor(conn: MavLinkConnection, target: Target, private readonly encoding: ParamEncoding, options: ParamOptions = {}) {
    super(conn, target, options)
  }

  /**
   * The parameter `id`; a `TIMEOUT` MavLinkError when no reply comes.
   *
   * @param id the parameter
   * @returns the parameter
   */
  async run(id: string): Promise<Param> {
    const read = new ParamRequestRead()
    read.targetSystem = this.target.system
    read.targetComponent = this.target.component
    read.paramId = id
    read.paramIndex = -1
    const r = await this.ask(`reading ${id}`, x => isValueOf(x, this.target, id), () => read)
    if (r?.message instanceof ParamValue) {
      return paramOf(r.message, this.encoding)
    }
    const { system, component } = this.target
    const tries = this.options.retries + 1
    throw new MavLinkError('TIMEOUT', `no PARAM_VALUE for ${id} from ${system}/${component} after ${tries} tries`)
  }
}

/** What a PARAM_SET came back as. */
export interface ParamSetResult {
  /** The value the autopilot reports after the set. */
  param: Param
  /** Whether that's the value asked for (an autopilot may refuse or round it). */
  verified: boolean
}

/**
 * Writes one parameter and reads the value back from the autopilot's PARAM_VALUE reply. Only a reply for this parameter
 * counts, and a value the autopilot changed is reported as unverified, never as success.
 */
export class ParamWrite extends Exchange {
  /**
   * A writer.
   *
   * @param conn the connection
   * @param target the autopilot
   * @param encoding how it encodes integers
   * @param options how to wait and retry
   */
  constructor(conn: MavLinkConnection, target: Target, private readonly encoding: ParamEncoding, options: ParamOptions = {}) {
    super(conn, target, options)
  }

  /**
   * Sets `id` to `value`; a ParamError when the value can't travel, a `TIMEOUT` MavLinkError when no reply comes.
   *
   * @param id the parameter
   * @param value the value
   * @returns the value read back
   */
  async run(id: string, value: TypedParamValue): Promise<ParamSetResult> {
    const request = new ParamSet()
    request.targetSystem = this.target.system
    request.targetComponent = this.target.component
    request.paramId = id
    request.paramValue = encodeParam(value, this.encoding)
    request.paramType = value.type
    const r = await this.ask(`writing ${id}`, x => isValueOf(x, this.target, id), () => request)
    if (r?.message instanceof ParamValue) {
      const param = paramOf(r.message, this.encoding)

      return { param, verified: sameParam(param.value, value) }
    }
    throw new MavLinkError('TIMEOUT', `no PARAM_VALUE for ${id} after PARAM_SET (${this.options.retries + 1} tries)`)
  }
}

/**
 * Asks the autopilot for AUTOPILOT_VERSION (its capabilities say how it encodes parameters, see `encodingOf`).
 * MAV_CMD_REQUEST_MESSAGE first; after half the tries the older MAV_CMD_REQUEST_AUTOPILOT_CAPABILITIES, for autopilots
 * that predate it.
 */
export class AutopilotVersionRead extends Exchange {
  /**
   * The autopilot's AUTOPILOT_VERSION.
   *
   * @returns the message, or null when it never answers
   */
  async run(): Promise<AutopilotVersion | null> {
    const accept = (r: Received): boolean => r.message instanceof AutopilotVersion && from(r, this.target)
    const r = await this.ask('AUTOPILOT_VERSION', accept, attempt => this.request(attempt))

    return r?.message instanceof AutopilotVersion ? r.message : null
  }

  /**
   * The request of an attempt.
   *
   * @param attempt which attempt
   * @returns the COMMAND_LONG
   */
  private request(attempt: number): CommandLong {
    const c = new CommandLong()
    c.targetSystem = this.target.system
    c.targetComponent = this.target.component
    c.confirmation = attempt
    const modern = attempt <= this.options.retries / 2
    c.command = modern ? MavCmd.REQUEST_MESSAGE : MavCmd.REQUEST_AUTOPILOT_CAPABILITIES
    c.param1 = modern ? AutopilotVersion.MSG_ID : 1

    return c
  }
}

/**
 * Whether a message is an IN_PROGRESS COMMAND_ACK.
 *
 * @param r the message
 * @returns true when it is
 */
function inProgress(r: Received): boolean {
  return r.message instanceof CommandAck && r.message.result === MavResult.IN_PROGRESS
}

/**
 * Whether a message is the target's COMMAND_ACK of `command`.
 *
 * @param r the message
 * @param target the target
 * @param command the MAV_CMD
 * @returns true when it is
 */
function isAckOf(r: Received, target: Target, command: number): boolean {
  return r.message instanceof CommandAck && from(r, target) && r.message.command === command
}

/** Where a COMMAND_INT points: `x` and `y` are latitude and longitude in degrees × 1e7 (or any integer), `z` a float. */
export interface CommandPosition {
  /** The MAV_FRAME. */
  frame: number
  /** Latitude × 1e7, or any integer the command takes. */
  x: number
  /** Longitude × 1e7, or any integer the command takes. */
  y: number
  /** Altitude, or any float the command takes. */
  z: number
}

/**
 * The seven parameters of a command, zero-filled.
 *
 * @param params the parameters given
 * @returns seven values
 */
function seven(params: number[]): number[] {
  return Array.from({ length: 7 }, (_, i) => params[i] ?? 0)
}

/**
 * Sends a COMMAND_LONG and waits for its COMMAND_ACK, asking again (with the confirmation number raised, as the protocol
 * says) when no ack comes. IN_PROGRESS acks are waited past.
 */
export class CommandCall extends Exchange {
  /**
   * MAV_RESULT of `command` with up to seven parameters; a `TIMEOUT` MavLinkError when nothing acks it.
   *
   * @param command the MAV_CMD
   * @param params its parameters
   * @returns the MAV_RESULT
   */
  run(command: number, params: number[] = []): Promise<number> {
    const p = seven(params)

    return this.exchange(command, attempt => {
      const c = new CommandLong()
      c.targetSystem = this.target.system
      c.targetComponent = this.target.component
      c.command = command
      c.confirmation = attempt
      Object.assign(c, Object.fromEntries(p.map((v, i) => [`param${i + 1}`, v])))

      return c
    })
  }

  /**
   * MAV_RESULT of `command` sent as a COMMAND_INT: `params` are its first four parameters (floats), the position its
   * integer x and y and float z, in its frame. A position does not lose precision as it does in a COMMAND_LONG's
   * floats. Like `run`: a `TIMEOUT` MavLinkError when nothing acks it; with `retries` 0 the command is sent once.
   *
   * @param command the MAV_CMD
   * @param position the frame, x, y and z
   * @param params the first four parameters
   * @returns the MAV_RESULT
   */
  runInt(command: number, position: CommandPosition, params: number[] = []): Promise<number> {
    const p = seven(params)

    return this.exchange(command, () => {
      const c = new CommandInt()
      c.targetSystem = this.target.system
      c.targetComponent = this.target.component
      c.command = command
      c.frame = position.frame
      Object.assign(c, Object.fromEntries(p.slice(0, 4).map((v, i) => [`param${i + 1}`, v])))
      c.param5 = position.x
      c.param6 = position.y
      c.param7 = position.z

      return c
    })
  }

  /**
   * Sends what `make` builds and waits for the ack of `command`, as `run` does. With no retries (a command that must
   * never be sent twice) the one wait takes only a FINAL ack (an IN_PROGRESS is let go by, inside the same timeout); with
   * retries an IN_PROGRESS is the signal to ask again.
   *
   * @param command the MAV_CMD
   * @param make the request (told which attempt it is)
   * @returns the MAV_RESULT
   */
  async exchange(command: number, make: (attempt: number) => MavLinkData): Promise<number> {
    const name = MavCmd.nameOf(command) ?? `${command}`
    const finalOnly = this.options.retries === 0
    const accept = (r: Received): boolean => isAckOf(r, this.target, command) && !(finalOnly && inProgress(r))
    const r = await this.ask(name, accept, make, x => !inProgress(x))
    if (r?.message instanceof CommandAck) {
      return r.message.result
    }
    throw new MavLinkError('TIMEOUT', `no COMMAND_ACK for ${name} after ${this.options.retries + 1} tries`)
  }

  /**
   * Asks for `messageId` every `intervalUs` microseconds (MAV_CMD_SET_MESSAGE_INTERVAL; -1 stops it, 0 is the autopilot's
   * default).
   *
   * @param messageId the message
   * @param intervalUs the interval
   * @returns the MAV_RESULT
   */
  setMessageInterval(messageId: number, intervalUs: number): Promise<number> {
    return this.run(MavCmd.SET_MESSAGE_INTERVAL, [messageId, intervalUs])
  }
}
