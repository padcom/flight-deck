// How well the vehicle's sensors do, from the messages of the link: how sure its position estimate (EKF) is, and how it shakes.
import type { HeardMessage } from '@flight-deck/contract'
import { textIn } from './fieldGraph'

/** A value as a bar. */
export interface Bar {
  /** The field. */
  name: string
  /** Its value. */
  value: number
  /** How long the bar is (0–1). */
  part: number
  /** How bad it is. */
  standing: 'good' | 'doubtful' | 'bad'
}

/** A message whose fields are drawn as bars. */
interface Drawn {
  /** The message. */
  message: string
  /** The fields. */
  fields: readonly string[]
  /** From where a value is doubtful, from where it is bad, and where the bar ends. */
  limits: readonly [doubtful: number, bad: number, end: number]
}

/** The EKF's variances. */
export const EKF: Drawn = {
  message: 'EKF_STATUS_REPORT', limits: [0.5, 0.8, 1],
  fields: ['velocity_variance', 'pos_horiz_variance', 'pos_vert_variance', 'compass_variance', 'terrain_alt_variance'],
}

/** The vibration (m/s²). */
export const VIBRATION: Drawn = {
  message: 'VIBRATION', limits: [30, 60, 90], fields: ['vibration_x', 'vibration_y', 'vibration_z'],
}

/** How often an accelerometer was at the end of its range. */
export const CLIPPING: Drawn = {
  message: 'VIBRATION', limits: [1, 100, 1000], fields: ['clipping_0', 'clipping_1', 'clipping_2'],
}

/** The raw sensors, and the radio's statistics. */
export const RAW: readonly string[] = [
  'RAW_IMU', 'SCALED_IMU', 'SCALED_IMU2', 'SCALED_IMU3', 'SCALED_PRESSURE', 'SCALED_PRESSURE2', 'RADIO_STATUS', 'RADIO',
]

/**
 * How bad a value is.
 *
 * @param value the value
 * @param limits from where it is doubtful, and bad
 * @returns how bad
 */
function standingOf(value: number, limits: Drawn['limits']): Bar['standing'] {
  if (value >= limits[1]) {
    return 'bad'
  }

  return value >= limits[0] ? 'doubtful' : 'good'
}

/**
 * The bars of a message's fields.
 *
 * @param messages the messages of the link
 * @param drawn what is drawn
 * @returns the bars (none when the message was not heard)
 */
export function barsOf(messages: readonly HeardMessage[], drawn: Drawn): Bar[] {
  const fields = messages.find(({ name }) => name === drawn.message)?.fields ?? []

  return fields.filter(([name]) => drawn.fields.includes(name)).map(([name, text]) => {
    const value = Number(text)

    return { name, value, part: Math.min(1, Math.max(0, value / drawn.limits[2])), standing: standingOf(value, drawn.limits) }
  })
}

/** A flag of the EKF's. */
export interface Flag {
  /** Which. */
  id: string
  /** Whether it is set. */
  on: boolean
  /** Whether that is bad. */
  bad: boolean
}

/** The EKF's flags (EKF_STATUS_FLAGS), by their bits; those that are bad when they are set at the end. */
const FLAGS: readonly [id: string, bit: number, bad: boolean][] = [
  ['attitude', 1, false],
  ['velocityHorizontal', 2, false],
  ['velocityVertical', 4, false],
  ['positionRelative', 8, false],
  ['positionAbsolute', 16, false],
  ['altitude', 32, false],
  ['aboveGround', 64, false],
  ['willRelative', 256, false],
  ['willAbsolute', 512, false],
  ['constant', 128, true],
  ['uninitialized', 1024, true],
  ['glitching', 32_768, true],
]

/**
 * The EKF's flags.
 *
 * @param messages the messages of the link
 * @returns the flags; none while the vehicle does not say
 */
export function flagsOf(messages: readonly HeardMessage[]): Flag[] {
  const value = textIn(messages.find(({ name }) => name === EKF.message), 'flags')

  return value === ''
    ? []
    : FLAGS.map(([id, bit, worse]) => {
      const on = (Number(value) & bit) !== 0

      return { id, on, bad: on && worse }
    })
}
