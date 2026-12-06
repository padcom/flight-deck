// The radio calibration of Mission Planner's Radio Calibration page (ConfigRadioInput `BUT_Calibrateradio_Click`): while the
// user moves every stick and switch to its ends, the lowest and highest pulse of each channel is kept (a pulse outside 800 to
// 2200 µs is none); then, with the sticks centred and the throttle down, each channel's pulse is its trim (held between its
// min and max). A channel is written only when what was found makes sense (MP's rule: min < max, none of them 0, the trim
// between them), as RCn_MIN, RCn_MAX and RCn_TRIM. The bars show the channels live with the channel map's names (RCMAP_*).

/** Where the radio calibration is. */
export type RadioPhase = 'idle' | 'recording' | 'centring' | 'review' | 'saved'

/** The radio calibration: its phase and what it found, by channel (index 0 is channel 1). */
export interface RadioCal {
  /** Where it is. */
  phase: RadioPhase
  /** The lowest pulse of each channel (0: none yet). */
  min: number[]
  /** The highest. */
  max: number[]
  /** The pulse with the sticks centred, held between min and max. */
  trim: number[]
}

/** What the calibration found for one channel. */
export interface ChannelResult {
  /** The channel, from 1. */
  channel: number
  /** Its lowest pulse (µs). */
  min: number
  /** Its highest. */
  max: number
  /** Its trim. */
  trim: number
  /** Whether it makes sense, and is written. */
  valid: boolean
}

/** A parameter the calibration writes. */
export interface RadioWrite {
  /** Its name. */
  name: string
  /** Its value. */
  value: number
}

/** No calibration. */
export const RADIO_IDLE: RadioCal = { phase: 'idle', min: [], max: [], trim: [] }

/** The lowest and highest pulse that is one (µs). */
export const PULSE_RANGE = { low: 800, high: 2200 } as const

/** The channel map's parameters, in the order MP draws the sticks. */
export const RCMAP = [
  { param: 'RCMAP_ROLL', role: 'roll' },
  { param: 'RCMAP_PITCH', role: 'pitch' },
  { param: 'RCMAP_THROTTLE', role: 'throttle' },
  { param: 'RCMAP_YAW', role: 'yaw' },
] as const

/** A role of the channel map. */
export type Role = (typeof RCMAP)[number]['role']

/**
 * Whether a pulse is one (a receiver's 0 or 65535 is not).
 *
 * @param pulse the pulse (µs)
 * @returns true when it is
 */
export function isPulse(pulse: number | undefined): pulse is number {
  return pulse !== undefined && pulse > PULSE_RANGE.low && pulse < PULSE_RANGE.high
}

/**
 * The lower of two, where 0 is none.
 *
 * @param kept the one kept (0: none)
 * @param pulse the new pulse
 * @returns the lower
 */
function lower(kept: number | undefined, pulse: number): number {
  return kept === undefined || kept === 0 ? pulse : Math.min(kept, pulse)
}

/**
 * Begins the recording: nothing found yet.
 *
 * @returns the calibration
 */
export function startRadio(): RadioCal {
  return { phase: 'recording', min: [], max: [], trim: [] }
}

/**
 * Takes the pulses of the channels into the extremes, while it records.
 *
 * @param cal the calibration
 * @param channels the pulse of each channel (µs; channel 1 first)
 * @returns the calibration
 */
export function recorded(cal: RadioCal, channels: readonly number[]): RadioCal {
  if (cal.phase !== 'recording') {
    return cal
  }
  const all = Array.from({ length: Math.max(channels.length, cal.min.length) }, (_, i) => channels[i])
  const min = all.map((p, i) => (isPulse(p) ? lower(cal.min[i], p) : cal.min[i] ?? 0))
  const max = all.map((p, i) => (isPulse(p) ? Math.max(cal.max[i] ?? 0, p) : cal.max[i] ?? 0))

  return { ...cal, min, max }
}

/**
 * Ends the recording: the user centres the sticks next. A recording that found no pulse on channel 1 is no calibration (MP:
 * "Bad channel 1 input, canceling").
 *
 * @param cal the calibration
 * @returns the calibration, or idle
 */
export function stopRecording(cal: RadioCal): RadioCal {
  return isPulse(cal.min[0]) ? { ...cal, phase: 'centring' } : RADIO_IDLE
}

/**
 * Takes the trims: each channel's pulse now, held between its min and max.
 *
 * @param cal the calibration
 * @param channels the pulse of each channel
 * @returns the calibration, to review
 */
export function centred(cal: RadioCal, channels: readonly number[]): RadioCal {
  const trim = cal.min.map((min, i) => Math.min(Math.max(channels[i] ?? 0, min), cal.max[i] ?? 0))

  return { ...cal, phase: 'review', trim }
}

/**
 * Whether what a channel found makes sense (MP: min < max, none of them 0, the trim between them).
 *
 * @param r the channel
 * @returns true when it does
 */
function sensible(r: Omit<ChannelResult, 'valid'>): boolean {
  return r.min > 0 && r.min < r.max && r.trim >= r.min && r.trim <= r.max
}

/**
 * What the calibration found, by channel.
 *
 * @param cal the calibration
 * @returns the channels
 */
export function radioResults(cal: RadioCal): ChannelResult[] {
  return cal.min.map((min, i) => {
    const r = { channel: i + 1, min, max: cal.max[i] ?? 0, trim: cal.trim[i] ?? 0 }

    return { ...r, valid: sensible(r) }
  })
}

/**
 * The parameters the calibration writes: RCn_MIN, RCn_MAX and RCn_TRIM of every channel that makes sense and that the
 * vehicle has.
 *
 * @param results what it found
 * @param has whether the vehicle has a parameter
 * @returns the names and values
 */
export function radioWrites(results: readonly ChannelResult[], has: (name: string) => boolean): RadioWrite[] {
  return results
    .filter(r => r.valid)
    .flatMap(r => [
      { name: `RC${r.channel}_MIN`, value: r.min },
      { name: `RC${r.channel}_MAX`, value: r.max },
      { name: `RC${r.channel}_TRIM`, value: r.trim },
    ])
    .filter(w => has(w.name))
}

/**
 * The role of each channel by the channel map.
 *
 * @param valueOf the vehicle's value of a parameter
 * @returns the role by channel (from 1)
 */
export function channelRoles(valueOf: (name: string) => number | undefined): Map<number, Role> {
  return new Map(RCMAP.flatMap(({ param, role }) => {
    const channel = valueOf(param)

    return channel === undefined || channel < 1 ? [] : [[channel, role] as const]
  }))
}

/**
 * Where a pulse is on a bar from 800 to 2200 µs.
 *
 * @param pulse the pulse
 * @returns 0 to 1
 */
export function barValue(pulse: number): number {
  return (pulse - PULSE_RANGE.low) / (PULSE_RANGE.high - PULSE_RANGE.low)
}

/** One channel's bar. */
export interface RadioBar {
  /** The channel, from 1. */
  channel: number
  /** Its pulse now (µs; 0: none). */
  pulse: number
  /** Its lowest pulse in the calibration (0: none). */
  min: number
  /** Its highest. */
  max: number
  /** Its role by the channel map, if it has one. */
  role: Role | null
}

/**
 * The bars of the channels: at least `shown`, more when the receiver has more.
 *
 * @param channels the pulses now
 * @param cal the calibration (its extremes are marked)
 * @param roles the role by channel
 * @param shown how many at least
 * @returns the bars
 */
export function radioBars(channels: readonly number[], cal: RadioCal, roles: ReadonlyMap<number, Role>, shown = 8): RadioBar[] {
  const at = (list: readonly number[], i: number): number => list[i] ?? 0

  return Array.from({ length: Math.max(shown, channels.length) }, (_, i) => ({
    channel: i + 1, pulse: at(channels, i), min: at(cal.min, i), max: at(cal.max, i), role: roles.get(i + 1) ?? null,
  }))
}
