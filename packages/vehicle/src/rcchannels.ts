// The channels of the radio, from RC_CHANNELS (ArduPilot: libraries/GCS_MAVLink/GCS_Common.cpp `send_rc_channels`; the
// microseconds of the pulse of each channel the receiver gives, 65535 for a channel that is not used, and rssi 0 to 254
// or 255 for "unknown"): what the Radio page draws, and what its calibration reads the extremes from.
import { type MavLinkConnection, type Received, RcChannels } from '@flight-deck/mavlink'
import { type Target, from } from './operations'

/** The pulse (µs) the message gives for a channel it does not carry: 0 here (65535 in the message). */
export const NO_PULSE = 0

/** One RC_CHANNELS. */
export interface RcReading {
  /** Milliseconds since the vehicle booted. */
  timeBootMs: number
  /** How many channels the receiver has (0 to 18); with RC from overrides only, how many of them carry a pulse. */
  count: number
  /**
   * The pulse of each of the `count` channels in µs; 0 where the message says "not used" (65535) or the channel is past
   * `count`.
   */
  pulses: number[]
  /**
   * The signal strength as the vehicle gives it, 0 to 254 (not a percentage: what the receiver reports), or -1 when it
   * does not know it (255).
   */
  rssi: number
}

/**
 * A pulse as the message gives it: 65535 and 0 are no pulse, a real one is 800 to 2200 µs; anything else is taken as it
 * is.
 *
 * @param raw the message's value
 * @returns the pulse
 */
function pulseOf(raw: number): number {
  return raw === 65535 ? NO_PULSE : raw
}

/**
 * How many channels carry a pulse when the message says none do: up to the last one that isn't 0 or 65535, or 0.
 *
 * ArduPilot's `chancount` is the RC receiver protocol's channel count, while the pulses are the channels' inputs,
 * overrides included. RC that comes only as RC_CHANNELS_OVERRIDE (an ExpressLRS receiver in MAVLink mode, a joystick on a
 * ground station) gives `chancount` 0 with every overridden channel's pulse: such a vehicle has a radio, and these are its
 * channels.
 *
 * @param raw the message's values
 * @returns the count
 */
function overriddenCount(raw: number[]): number {
  return raw.findLastIndex(p => p !== 0 && p !== 65535) + 1
}

/**
 * The reading `m` says: channel i (0 to 17) is `pulses[i]`, only the `chancount` the receiver has, at most 18. With a
 * `chancount` of 0, the channels up to the last one with a pulse (RC from overrides only: `overriddenCount`).
 *
 * @param m the message
 * @returns the reading
 */
export function rcReadingOf(m: RcChannels): RcReading {
  const raw = [
    m.chan1Raw,
    m.chan2Raw,
    m.chan3Raw,
    m.chan4Raw,
    m.chan5Raw,
    m.chan6Raw,
    m.chan7Raw,
    m.chan8Raw,
    m.chan9Raw,
    m.chan10Raw,
    m.chan11Raw,
    m.chan12Raw,
    m.chan13Raw,
    m.chan14Raw,
    m.chan15Raw,
    m.chan16Raw,
    m.chan17Raw,
    m.chan18Raw,
  ]
  const count = m.chancount > 0 ? Math.min(m.chancount, 18) : overriddenCount(raw)

  return {
    timeBootMs: m.timeBootMs,
    count,
    pulses: raw.slice(0, count).map(pulseOf),
    rssi: m.rssi === 255 ? -1 : m.rssi,
  }
}

/** Keeps the latest RC_CHANNELS of a vehicle. `conn.run()` must be running; `stop()` ends it. */
export class RcMonitor {
  /** The latest reading, or null before the first. */
  latest: RcReading | null = null
  /** How many readings came. */
  count = 0
  private readonly listener: number

  /**
   * Starts listening.
   *
   * @param conn the connection
   * @param target the vehicle
   */
  constructor(private readonly conn: MavLinkConnection, private readonly target: Target) {
    this.listener = conn.on(r => this.heard(r))
  }

  /**
   * Takes an RC_CHANNELS from the vehicle.
   *
   * @param r a message
   */
  private heard(r: Received): void {
    const m = r.message
    if (m instanceof RcChannels && from(r, this.target)) {
      this.latest = rcReadingOf(m)
      this.count += 1
    }
  }

  /** Stops listening. */
  stop(): void {
    this.conn.off(this.listener)
  }
}

/** The shortest pulse (µs) that is taken for a channel's (see `MAX_PULSE`). */
export const MIN_PULSE = 800

/**
 * The longest pulse (µs) that is taken for a channel's: a receiver gives 1000 to 2000 (800 to 2200 for the ends of an
 * extended range). A pulse outside them (a glitch of 1 µs, a 9000 µs spike) is not a reading, and never becomes an RCn_MIN
 * or RCn_MAX.
 */
export const MAX_PULSE = 2200

/**
 * The least and the greatest pulse of each channel over the readings it is given: what the radio calibration captures
 * while the user moves the sticks and the switches. A pulse of 0 (no pulse) is not a reading, and a pulse outside 800 to
 * 2200 µs is a glitch that is counted in `glitches` and kept out of the extremes (the values come from a vehicle, and are
 * written to its parameters).
 */
export class RcExtremes {
  /** The least pulse of each channel (0: not seen). */
  readonly mins: number[] = []
  /** The greatest pulse of each channel (0: not seen). */
  readonly maxs: number[] = []
  /** How many readings it has had. */
  readings = 0
  /** How many pulses were outside 800 to 2200 µs (not counting channels with no pulse), and kept out. */
  glitches = 0

  /**
   * Takes a reading in.
   *
   * @param r the reading
   */
  observe(r: RcReading): void {
    this.readings += 1
    r.pulses.slice(0, r.count).forEach((p, i) => this.take(i, p))
  }

  /**
   * Takes one channel's pulse in.
   *
   * @param i the channel (0 based)
   * @param p the pulse
   */
  private take(i: number, p: number): void {
    if (p <= 0) {
      return
    }
    if (p < MIN_PULSE || p > MAX_PULSE) {
      this.glitches += 1

      return
    }
    this.widen(i, p)
  }

  /**
   * Widens a channel's extremes to a pulse.
   *
   * @param i the channel (0 based)
   * @param p the pulse (800 to 2200 µs)
   */
  private widen(i: number, p: number): void {
    while (this.mins.length <= i) {
      this.mins.push(0)
      this.maxs.push(0)
    }
    this.mins[i] = this.mins[i] === 0 ? p : Math.min(this.mins[i]!, p)
    this.maxs[i] = Math.max(this.maxs[i]!, p)
  }

  /**
   * How far channel `i` (0 based) moved, in µs.
   *
   * @param i the channel
   * @returns the travel, 0 when it has not been seen
   */
  travel(i: number): number {
    return (this.maxs[i] ?? 0) - (this.mins[i] ?? 0)
  }
}
