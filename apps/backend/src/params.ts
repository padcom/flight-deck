// The parameters of the connected vehicle: the download (by file transfer where the vehicle has it, else the list, as
// packages/vehicle's ParamDownload decides), the values known, setting one (read back from the vehicle's reply), and the
// PARAM_VALUEs the vehicle sends by itself (another ground station set one, or the autopilot did). One per link session.
import type { ParamDefault, ParamEntry, ParamSetOutcome, ParamsFallback, ParamsState } from '@flight-deck/contract'
import { type AutopilotVersion, type MavLinkConnection, MavParamType, ParamValue, type Received } from '@flight-deck/mavlink'
import {
  AutopilotVersionRead, type Param, ParamDownload, type ParamDownloadResult, ParamEncoding, ParamRead, ParamWrite, type Target,
  TypedParamValue, decodeParam, encodingOf,
} from '@flight-deck/vehicle'

/** Who hears what the parameters have to say. */
export interface ParamsListener {
  /** The list changed state. */
  state(state: ParamsState): void
  /** Values changed. */
  changed(entries: ParamEntry[]): void
}

/**
 * A parameter as the UI sees it.
 *
 * @param p the parameter
 * @returns the entry
 */
function entryOf(p: Param): ParamEntry {
  return { name: p.id, value: p.value.value, type: p.value.type }
}

/**
 * A value of a type, as the vehicle takes it.
 *
 * @param value the number
 * @param type MAV_PARAM_TYPE
 * @returns the typed value
 */
function typed(value: number, type: number): TypedParamValue {
  const real = type === MavParamType.REAL32 || type === MavParamType.REAL64

  return real ? TypedParamValue.real(value, type) : TypedParamValue.int(value, type)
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
 * The firmware default of every parameter of a download (the vehicle sends one only where it differs from the value), when the
 * vehicle sent them.
 *
 * @param result the download
 * @returns the defaults in name order, or null when they are not known
 */
export function defaultsOf(result: ParamDownloadResult): ParamDefault[] | null {
  if (!result.defaultsKnown) {
    return null
  }
  const differing = new Map(result.defaults.map(d => [d.id, d.value.value]))

  return result.params
    .map(p => ({ name: p.id, value: differing.get(p.id) ?? p.value.value }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en'))
}

/**
 * The list once downloaded: how many, whether all, how they came, and why not by file when they didn't.
 *
 * @param result the download
 * @returns the state
 */
function readyOf(result: ParamDownloadResult): ParamsState {
  const source = result.source === 'ftp' ? 'ftp' : 'list'
  const ready: ParamsState = { kind: 'ready', count: result.count, complete: result.complete, source }

  return result.fallback === undefined ? ready : { ...ready, fallback: result.fallback as ParamsFallback }
}

/** The parameters of one vehicle. */
export class VehicleParams {
  private current: ParamsState = { kind: 'none' }
  private readonly values = new Map<string, ParamEntry>()
  private encoding: ParamEncoding | null = null
  private firmwareDefaults: ParamDefault[] | null = null
  private autopilot: Promise<AutopilotVersion | null> | null = null
  private readonly listener: number

  /**
   * Starts following the vehicle's PARAM_VALUEs.
   *
   * @param conn the connection
   * @param target the vehicle
   * @param heard who hears about changes
   */
  constructor(private readonly conn: MavLinkConnection, private readonly target: Target, private readonly heard: ParamsListener) {
    this.listener = conn.on(r => this.broadcast(r))
  }

  /**
   * The state of the list.
   *
   * @returns it
   */
  state(): ParamsState {
    return this.current
  }

  /**
   * The parameters known, by name.
   *
   * @returns them
   */
  list(): ParamEntry[] {
    return [...this.values.values()].sort((a, b) => a.name.localeCompare(b.name, 'en'))
  }

  /**
   * Downloads every parameter.
   *
   * @returns the state after it
   */
  async download(): Promise<ParamsState> {
    this.change({ kind: 'downloading', received: 0, total: 0, method: null })

    try {
      const encoding = await this.encodingOfVehicle()
      const progress = (received: number, total: number, unit: string): void => {
        this.change({ kind: 'downloading', received, total, method: unit === 'bytes' ? 'ftp' : 'list' })
      }
      const result = await new ParamDownload(this.conn, this.target, encoding, { withDefaults: true }).run(progress)
      if (result.params.length === 0) {
        throw new Error('The vehicle sent none')
      }
      result.params.forEach(p => this.values.set(p.id, entryOf(p)))
      this.firmwareDefaults = defaultsOf(result)
      this.heard.changed(this.list())

      return this.change(readyOf(result))
    } catch (error) {
      return this.change({ kind: 'failed', error: errorText(error) })
    }
  }

  /**
   * The firmware defaults of the last download.
   *
   * @returns them in name order, or null when the vehicle did not send them
   */
  defaults(): ParamDefault[] | null {
    return this.firmwareDefaults
  }

  /**
   * Sets a parameter.
   *
   * @param name its name
   * @param value its new value
   * @returns the value the vehicle took, or why not
   */
  async set(name: string, value: number): Promise<ParamSetOutcome> {
    const known = this.values.get(name)
    if (known === undefined) {
      return { ok: false, reasonKey: 'params.unknown', reasonParams: { name } }
    }
    try {
      const write = new ParamWrite(this.conn, this.target, await this.encodingOfVehicle())
      const { param } = await write.run(name, typed(value, known.type))
      this.remember(entryOf(param))

      return { ok: true, value: param.value.value }
    } catch (error) {
      return { ok: false, reasonKey: 'params.notSet', reasonParams: { name, error: errorText(error) } }
    }
  }

  /**
   * Reads some of the parameters again.
   *
   * @param names which
   * @returns how many the vehicle gave
   */
  async read(names: readonly string[]): Promise<number> {
    const reader = new ParamRead(this.conn, this.target, await this.encodingOfVehicle())
    const reads = names.filter(name => this.values.has(name)).map(async name => this.remember(entryOf(await reader.run(name))))

    return (await Promise.allSettled(reads)).filter(({ status }) => status === 'fulfilled').length
  }

  /**
   * The firmware's version, AUTOPILOT_VERSION's flight_sw_version (major, minor, patch and release type, a byte each).
   *
   * @returns it, or null when the vehicle doesn't say
   */
  async firmwareVersion(): Promise<number | null> {
    const version = await this.autopilotVersion()

    return version === null || version.flightSwVersion === 0 ? null : version.flightSwVersion
  }

  /**
   * The board's id, from AUTOPILOT_VERSION's board_version (ArduPilot: the id of its firmware files, in the upper half).
   *
   * @returns the id, or null when the vehicle doesn't say
   */
  async boardId(): Promise<number | null> {
    const version = await this.autopilotVersion()

    return version === null || version.boardVersion < 65536 ? null : Math.floor(version.boardVersion / 65536)
  }

  /** Stops following the vehicle. */
  stop(): void {
    this.conn.off(this.listener)
  }

  /**
   * How the vehicle encodes integers: from its AUTOPILOT_VERSION, asked once (ArduPilot's C cast when it doesn't say).
   *
   * @returns the encoding
   */
  private async encodingOfVehicle(): Promise<ParamEncoding> {
    if (this.encoding === null) {
      const version = await this.autopilotVersion()
      this.encoding = (version === null ? null : encodingOf(version.capabilities)) ?? ParamEncoding.CCast
    }

    return this.encoding
  }

  /**
   * The vehicle's AUTOPILOT_VERSION, asked once (the encoding and the firmware version share the answer).
   *
   * @returns the message, or null when the vehicle never answered
   */
  private autopilotVersion(): Promise<AutopilotVersion | null> {
    this.autopilot ??= new AutopilotVersionRead(this.conn, this.target).run()

    return this.autopilot
  }

  /**
   * Takes note of a PARAM_VALUE the vehicle sent, when the list is known (a download takes its own).
   *
   * @param r a message
   */
  private broadcast(r: Received): void {
    const m = r.message
    if (m instanceof ParamValue && this.listens(r)) {
      const value = decodeParam(m.paramValue, m.paramType, this.encoding ?? ParamEncoding.CCast)
      this.remember({ name: m.paramId, value: value.value, type: m.paramType })
    }
  }

  /**
   * Whether a message is taken as a change: from this vehicle's autopilot, once the list is known (a download takes its own).
   *
   * @param r the message
   * @returns true when it is
   */
  private listens(r: Received): boolean {
    const { sysid, compid } = r.packet.header
    const ours = sysid === this.target.system && compid === this.target.component

    return ours && this.current.kind === 'ready'
  }

  /**
   * Keeps a value and says so when it changed.
   *
   * @param entry the parameter
   */
  private remember(entry: ParamEntry): void {
    const before = this.values.get(entry.name)
    this.values.set(entry.name, entry)

    if (before?.value !== entry.value) {
      this.heard.changed([entry])
    }
  }

  /**
   * Changes the state and says so.
   *
   * @param state the new state
   * @returns the same
   */
  private change(state: ParamsState): ParamsState {
    this.current = state
    this.heard.state(state)

    return state
  }
}
