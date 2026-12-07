// The joystick as the UI has it: what moves each channel (kept in this window's storage), and the sticks' positions, read from
// the browser's Gamepad API and given to the backend while the joystick flies the vehicle. Their position is only known while the
// window is in front (a window behind gets no news of them), so it stops, and the radio flies, as soon as it is not.
import { type StorageLike, useStorage } from '@vueuse/core'
import type { ControlOutcome } from '@flight-deck/contract'
import { type ShallowRef, shallowRef } from 'vue'
import type { ToolClient } from './toolStores'

/** What moves a channel. */
export interface JoystickChannel {
  /** `''` for the radio, `axis:0`, `button:3`. */
  source: string
  /** Whether it moves the other way. */
  reverse: boolean
  /** How much softer it is around the middle (%). */
  expo: number
}

/** A channel's pulses (µs). */
export interface ChannelLimits {
  /** The least. */
  min: number
  /** The middle. */
  trim: number
  /** The greatest. */
  max: number
}

/** The part of the browser's Gamepad that is used. */
export type Pad = Pick<Gamepad, 'id' | 'axes'> & { readonly buttons: readonly Pick<GamepadButton, 'value'>[] }

/** The joystick. */
export interface JoystickStore {
  /** What moves each channel. */
  channels: ShallowRef<readonly JoystickChannel[]>
  /** Whether it flies the vehicle. */
  on: ShallowRef<boolean>
  /** The joystick plugged in, or null. */
  pad(): Pad | null
  /** Flies the vehicle with it. */
  start(limits: (channel: number) => ChannelLimits, ended: (reasonKey: string) => void): Promise<ControlOutcome>
  /** Gives the vehicle back to the radio. */
  stop(): Promise<ControlOutcome>
}

/** What a store works with (tests give their own). */
export interface JoystickParts {
  /** The joysticks plugged in. */
  pads: () => readonly (Pad | null)[]
  /** Whether the window is in front. */
  inFront: () => boolean
  /** Where the choices are kept. */
  storage: StorageLike
}

/** How many channels there are to choose. */
const CHANNELS = 8
/** How often the sticks are given (ms). */
const EVERY_MS = 40
/** Where the choices are kept. */
const KEY = 'flight-deck:joystick'
/** A channel left to the radio. */
const RADIO: JoystickChannel = { source: '', reverse: false, expo: 0 }

/** The browser. */
const BROWSER: JoystickParts = {
  // None where there is no Gamepad API (the tests' browser).
  pads: () => ('getGamepads' in navigator ? navigator.getGamepads() : []),
  inFront: () => document.hasFocus() && !document.hidden,
  get storage() {
    return localStorage
  },
}

/**
 * Whether anything moves a channel.
 *
 * @param channels the channels
 * @returns true when something does
 */
export function mapped(channels: readonly JoystickChannel[]): boolean {
  return channels.some(c => c.source !== '')
}

/**
 * The pulses of the vehicle's channels, from its radio calibration.
 *
 * @param param a parameter's value
 * @returns the pulses of a channel (from 1)
 */
export function limitsOf(param: (name: string) => number | undefined): (channel: number) => ChannelLimits {
  const or = (name: string, value: number): number => param(name) ?? value
  const throttle = or('RCMAP_THROTTLE', 3)

  return channel => {
    const [min, max] = [or(`RC${channel}_MIN`, 1000), or(`RC${channel}_MAX`, 2000)]
    const middle = (min + max) / 2

    // The throttle's trim is its least: it goes evenly from one end to the other.
    return { min, max, trim: channel === throttle ? middle : or(`RC${channel}_TRIM`, middle) }
  }
}

/**
 * How far a source is moved.
 *
 * @param pad the joystick
 * @param source the source
 * @returns from -1 to 1; null when the joystick has no such source
 */
export function positionOf(pad: Pad, source: string): number | null {
  // A button is at one end or the other.
  const ends = pad.buttons.map(({ value }) => value * 2 - 1)
  const [kind, index] = source.split(':')
  const all = kind === 'axis' ? pad.axes : ends

  return all[Number(index)] ?? null
}

/**
 * The pulse of a channel.
 *
 * @param pad the joystick
 * @param channel what moves it
 * @param limits its pulses
 * @returns the pulse, or -1 for the radio
 */
export function pulseOf(pad: Pad, channel: JoystickChannel, limits: ChannelLimits): number {
  const raw = positionOf(pad, channel.source)
  if (raw === null) {
    return -1
  }
  const x = Math.max(-1, Math.min(1, raw)) * (channel.reverse ? -1 : 1)
  const soft = Math.max(0, Math.min(100, channel.expo)) / 100
  const y = x * (1 - soft) + x ** 3 * soft
  const { min, trim, max } = limits

  return Math.round(trim + y * (y < 0 ? trim - min : max - trim))
}

/**
 * A channel as it was kept.
 *
 * @param kept what was kept
 * @returns the channel
 */
function channelOf(kept: unknown): JoystickChannel {
  const { source, reverse, expo } = { ...RADIO, ...Object(kept) as Partial<JoystickChannel> }
  const known = /^(?:axis|button):\d{1,2}$/u.test(String(source))

  return { source: known ? source : '', reverse: reverse === true, expo: Number(expo) || 0 }
}

/**
 * The channels as they were kept.
 *
 * @param text what was kept
 * @returns the channels
 */
function channelsOf(text: string | null): JoystickChannel[] {
  let kept: unknown = null
  try {
    kept = JSON.parse(text ?? '[]')
  } catch {
    // Not what was kept: the radio has them all.
  }

  return Array.from({ length: CHANNELS }, (_, i) => channelOf(Array.isArray(kept) ? kept[i] : null))
}

/** A run: what gives the sticks, and who hears it end. */
interface Run { timer: ReturnType<typeof setInterval>, ended: (reasonKey: string) => void }

/** The joystick over a backend client. */
class JoystickRun implements JoystickStore {
  readonly channels: JoystickStore['channels']
  readonly on = shallowRef(false)
  private run: Run | null = null

  /**
   * The joystick.
   *
   * @param client the client
   * @param offs takes what stops following it
   * @param parts what it works with
   */
  constructor(private readonly client: ToolClient, offs: (() => void)[], private readonly parts: JoystickParts) {
    this.channels = useStorage(KEY, channelsOf(null), parts.storage, {
      shallow: true, writeDefaults: false, serializer: { read: channelsOf, write: now => JSON.stringify(now) },
    })
    offs.push(
      client.on('joystick.state', state => {
        if (!state.on) {
          this.end(state.reasonKey)
        }
      }),
      () => void this.stop(),
    )
  }

  /**
   * The joystick plugged in.
   *
   * @returns it, or null
   */
  pad(): Pad | null {
    return this.parts.pads().find(pad => pad !== null) ?? null
  }

  /**
   * Flies the vehicle with it.
   *
   * @param limits the pulses of the channels
   * @param ended hears it end, when the user did not end it
   * @returns how it went
   */
  async start(limits: (channel: number) => ChannelLimits, ended: (reasonKey: string) => void): Promise<ControlOutcome> {
    const outcome = await this.client.request('joystick.start')

    if (outcome.ok) {
      this.run = { timer: setInterval(() => this.give(limits), EVERY_MS), ended }
      this.on.value = true
    }

    return outcome
  }

  /**
   * Gives the sticks' positions, or ends when they are not known.
   *
   * @param limits the pulses of the channels
   */
  private give(limits: (channel: number) => ChannelLimits): void {
    const pad = this.pad()
    if (pad === null || !this.parts.inFront()) {
      void this.client.request('joystick.stop')
      this.end(pad === null ? 'joystick.reason.gone' : 'joystick.reason.unfocused')

      return
    }
    const pulses = this.channels.value.map((channel, i) => pulseOf(pad, channel, limits(i + 1)))
    void this.client.request('joystick.sticks', { pulses })
  }

  /**
   * It ended.
   *
   * @param reasonKey why, when it was not the user
   */
  private end(reasonKey?: string): void {
    const { run } = this
    clearInterval(run?.timer)
    this.run = null
    this.on.value = false

    if (reasonKey !== undefined) {
      run?.ended(reasonKey)
    }
  }

  /**
   * Gives the vehicle back to the radio.
   *
   * @returns how it went
   */
  stop(): Promise<ControlOutcome> {
    const was = this.run
    this.end()

    return was === null ? Promise.resolve({ ok: true }) : this.client.request('joystick.stop')
  }
}

/**
 * The joystick over a backend client.
 *
 * @param client the client
 * @param offs takes what stops following it
 * @param parts what it works with
 * @returns the store
 */
export function createJoystickStore(client: ToolClient, offs: (() => void)[], parts: JoystickParts = BROWSER): JoystickStore {
  return new JoystickRun(client, offs, parts)
}
