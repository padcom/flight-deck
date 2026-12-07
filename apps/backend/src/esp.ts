// The settings of an ESP8266 WiFi bridge (mavesp8266): parameters of its own, at component 240 of the vehicle, its texts four
// letters to a number. Mission Planner's reset to defaults is left out: with no bridge at 240 to take it, ArduPilot takes that
// command for its own, and erases its own parameters.
import type { ControlOutcome, EspResult, EspSettings } from '@flight-deck/contract'
import { MavCmd, MavLinkError, MavParamType } from '@flight-deck/mavlink'
import {
  CommandCall, ParamEncoding, ParamList, type ParamOptions, ParamWrite, type Target, TypedParamValue,
} from '@flight-deck/vehicle'
import type { CalibrationLink } from './calibration'
import { answerOf, outcomeOfResult, refusal } from './outcomes'

/** The bridge's component. */
export const BRIDGE = 240

/** A refusal. */
type Refused = Extract<ControlOutcome, { ok: false }>

/** The settings that are texts, with the names of their parameters. */
const TEXTS = {
  ssid: 'WIFI_SSID', password: 'WIFI_PASSWORD', stationSsid: 'WIFI_SSIDSTA', stationPassword: 'WIFI_PWDSTA',
} as const

/** The settings that are numbers. */
const NUMBERS = { channel: 'WIFI_CHANNEL', baud: 'UART_BAUDRATE', mode: 'WIFI_MODE' } as const

/** The letters of a text. */
const LETTERS = 16

/**
 * Four letters as a number.
 *
 * @param text the text
 * @param part which four
 * @returns the number
 */
export function packed(text: string, part: number): number {
  const bytes = Array.from({ length: 4 }, (_, i) => text.charCodeAt(part * 4 + i) || 0)

  return new DataView(Uint8Array.from(bytes).buffer).getUint32(0, true)
}

/**
 * A text from its numbers.
 *
 * @param numbers the numbers
 * @returns the text
 */
export function unpacked(numbers: readonly number[]): string {
  const view = new DataView(new ArrayBuffer(numbers.length * 4))
  numbers.forEach((n, i) => view.setUint32(i * 4, n, true))
  const text = new TextDecoder('latin1').decode(view)

  return text.slice(0, text.includes('\0') ? text.indexOf('\0') : undefined)
}

/**
 * Whether settings are ones the bridge can have, and be reached with.
 *
 * @param s the settings
 * @returns true when they are
 */
function settable(s: EspSettings): boolean {
  const plain = Object.keys(TEXTS).every(k => /^[ -~]{0,16}$/u.test(s[k as keyof typeof TEXTS]))
  const joins = s.mode === 0 ? 0 : s.stationSsid.length - 1
  const least = [s.ssid.length - 1, s.password.length - 8, s.channel - 1, 13 - s.channel, joins]

  return plain && least.every(n => n >= 0)
}

/**
 * Why settings will not do.
 *
 * @param s the settings
 * @returns the reason's key, or null when they will
 */
function settingsFault(s: EspSettings): string | null {
  return settable(s) ? null : 'esp.reason.settings'
}

/**
 * The parameters of settings.
 *
 * @param s the settings
 * @returns their values, by name
 */
function paramsOf(s: EspSettings): Map<string, number> {
  const texts = Object.entries(TEXTS).flatMap(([key, name]) => Array.from({ length: LETTERS / 4 }, (_, part) => (
    [`${name}${part + 1}`, packed(s[key as keyof typeof TEXTS], part)] as const
  )))
  const numbers = Object.entries(NUMBERS).map(([key, name]) => [name, s[key as keyof typeof NUMBERS]] as const)

  return new Map([...texts, ...numbers])
}

/** The bridge. */
export class Esp {
  /** The bridge's parameters as they were read: their types and values. */
  private known = new Map<string, TypedParamValue>()

  /**
   * The bridge.
   *
   * @param link the link to the vehicle it is on
   * @param waits how long it is waited for
   */
  constructor(
    private readonly link: Pick<CalibrationLink, 'connection' | 'vehicle'>,
    private readonly waits: ParamOptions = {},
  ) {}

  /**
   * Where the bridge is.
   *
   * @returns the connection and its address, or null without a vehicle
   */
  private at() {
    const c = this.link.connection()
    const target: Target = { system: c?.target.system ?? 0, component: BRIDGE }

    return c === null ? null : { conn: c.conn, target }
  }

  /**
   * Reads the settings.
   *
   * @returns them, or why not
   */
  async load(): Promise<EspResult> {
    const at = this.at()
    this.known = new Map()

    if (at === null) {
      return refusal('vehicle.notConnected') as Refused
    }
    try {
      const { params } = await new ParamList(at.conn, at.target, ParamEncoding.Bytewise, this.waits).run()
      this.known = new Map(params.map(p => [p.id, p.value]))
    } catch (error) {
      if (!(error instanceof MavLinkError)) {
        throw error
      }
    }

    return this.settings()
  }

  /**
   * The settings that were read.
   *
   * @returns them, or a refusal when some are missing
   */
  private settings(): EspResult {
    const value = (name: string): number => this.known.get(name)?.value ?? 0
    const text = (name: string): string => unpacked([1, 2, 3, 4].map(i => value(`${name}${i}`)))
    const texts = Object.entries(TEXTS).map(([key, name]) => [key, text(name)])
    const numbers = Object.entries(NUMBERS).map(([key, name]) => [key, value(name)])
    if (!this.known.has('WIFI_SSID1')) {
      return refusal('esp.reason.none') as Refused
    }

    return { ok: true, settings: Object.fromEntries([...texts, ...numbers]) as EspSettings }
  }

  /**
   * Writes the settings that differ, and has the bridge keep them and restart.
   *
   * @param settings the settings
   * @returns how it went
   */
  save(settings: EspSettings): Promise<ControlOutcome> {
    const at = this.at()
    const why = this.objection(settings)
    if (at === null || why !== null) {
      return Promise.resolve(refusal(why ?? 'vehicle.notConnected'))
    }

    return this.write(at, settings)
  }

  /**
   * Why settings cannot be written.
   *
   * @param settings the settings
   * @returns the reason's key, or null when they can
   */
  private objection(settings: EspSettings): string | null {
    if (this.armed()) {
      return 'esp.reason.armed'
    }

    return this.read() ? settingsFault(settings) : 'esp.reason.none'
  }

  /**
   * Whether the bridge was read.
   *
   * @returns true when it was
   */
  private read(): boolean {
    return this.known.has('WIFI_SSID1')
  }

  /**
   * Writes a parameter.
   *
   * @param writer writes it
   * @param name the parameter
   * @param value its value
   * @returns whether the bridge took it
   */
  private async put(writer: ParamWrite, name: string, value: number): Promise<boolean> {
    const type = this.known.get(name)?.type ?? MavParamType.UINT32
    const answer = await answerOf(async () => Number((await writer.run(name, TypedParamValue.int(value, type))).verified))

    return answer === 1
  }

  /**
   * Writes the settings that differ.
   *
   * @param at the bridge
   * @param settings the settings
   * @returns how it went
   */
  private async write(at: NonNullable<ReturnType<Esp['at']>>, settings: EspSettings): Promise<ControlOutcome> {
    const writer = new ParamWrite(at.conn, at.target, ParamEncoding.Bytewise, this.waits)
    const changed = [...paramsOf(settings)].filter(([name, value]) => this.known.get(name)?.value !== value)

    for (const [name, value] of changed) {
      // eslint-disable-next-line no-await-in-loop -- one after the other
      if (!await this.put(writer, name, value)) {
        return refusal('esp.reason.refused', { name })
      }
    }

    return this.keep(at)
  }

  /**
   * Whether the vehicle is armed.
   *
   * @returns true when it is
   */
  private armed(): boolean {
    return this.link.vehicle().heartbeat?.armed === true
  }

  /**
   * Gives the bridge the settings it was made with.
   *
   * @returns how it went
   */
  async reset(): Promise<ControlOutcome> {
    const at = this.at()
    if (at === null) {
      return refusal('vehicle.notConnected')
    }
    if (this.armed()) {
      return refusal('esp.reason.armed')
    }
    const call = new CommandCall(at.conn, at.target, this.waits)
    const back = outcomeOfResult(await answerOf(() => call.run(MavCmd.PREFLIGHT_STORAGE, [2])))

    return back.ok ? this.keep(at) : back
  }

  /**
   * Has the bridge keep its settings and restart.
   *
   * @param at the bridge
   * @returns how it went
   */
  private async keep(at: NonNullable<ReturnType<Esp['at']>>): Promise<ControlOutcome> {
    const call = new CommandCall(at.conn, at.target, this.waits)
    const kept = outcomeOfResult(await answerOf(() => call.run(MavCmd.PREFLIGHT_STORAGE, [1])))

    if (kept.ok) {
      // It may restart before it answers.
      await answerOf(() => call.run(MavCmd.PREFLIGHT_REBOOT_SHUTDOWN, [0, 1]))
    }

    return kept
  }
}
