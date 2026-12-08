// How fast the vehicle flies, by its parameters, and how much of its battery a mission takes.
import type { Pace } from '@flight-deck/mission'
import type { ParamStore } from '../backend/params'
import { radiusFrom } from './radii'

/** What the user says, for what the vehicle doesn't. */
export interface PaceForm {
  /** How fast it flies (m/s), when no vehicle says. */
  speed: number
  /** How much current it takes as it flies (A; 0: not known). */
  current: number
  /** What its battery holds (mAh), when no vehicle says (0: not known). */
  capacity: number
}

/** What the user says at first. */
export const FIRST_PACE: PaceForm = { speed: 5, current: 0, capacity: 0 }

/** How much of a battery may be used (%). */
export const MOST_USED = 80

/** The parameters of each speed, and how many of their units a metre a second is: the first the vehicle has counts. */
const SPEEDS = {
  speed: {
    AIRSPEED_CRUISE: 1, TRIM_ARSPD_CM: 100, WP_SPD: 1, WPNAV_SPEED: 100, WP_SPEED: 1, CRUISE_SPEED: 1,
  },
  up: { WP_SPD_UP: 1, WPNAV_SPEED_UP: 100, TECS_CLMB_MAX: 1 },
  down: { WP_SPD_DN: 1, WPNAV_SPEED_DN: 100, TECS_SINK_MAX: 1 },
} as const

/** The parameters only a fixed wing has. */
const FIXED_WING = ['AIRSPEED_CRUISE', 'TRIM_ARSPD_CM']

/** The speeds up and down of a vehicle that doesn't say (m/s). */
const USUAL = { up: 2.5, down: 1.5, loiter: 50 }

/**
 * A speed of the vehicle's.
 *
 * @param values its parameters
 * @param which which
 * @returns metres a second, or null when it doesn't say
 */
export function speedOf(values: ParamStore['values']['value'], which: keyof typeof SPEEDS): number | null {
  const found = Object.entries(SPEEDS[which]).find(([name]) => Number(values.get(name)?.value) > 0)

  return found === undefined ? null : values.get(found[0])!.value / found[1]
}

/**
 * How fast the vehicle flies.
 *
 * @param values its parameters
 * @param own the speed the user says (m/s)
 * @returns how fast
 */
export function paceOf(values: ParamStore['values']['value'], own: number): Pace {
  const usual = { ...USUAL, speed: Math.max(0.1, own) }
  const said = (which: keyof typeof SPEEDS): number => speedOf(values, which) ?? usual[which]

  return {
    speed: said('speed'), up: said('up'), down: said('down'),
    loiter: Math.abs(Number(radiusFrom(values, 'loiter')?.metres ?? 0)) || USUAL.loiter,
    fixedWing: FIXED_WING.some(name => values.has(name)),
  }
}

/**
 * How much of a battery is used.
 *
 * @param seconds how long
 * @param current the current (A)
 * @param capacity what the battery holds (mAh)
 * @returns percent, or null when that can't be said
 */
export function batteryUsed(seconds: number, current: number, capacity: number): number | null {
  return current > 0 && capacity > 0 ? seconds / 3600 * current * 1000 / capacity * 100 : null
}

/**
 * A time as it is shown.
 *
 * @param seconds how long
 * @returns minutes and seconds
 */
export function timeText(seconds: number): string {
  const whole = Math.round(seconds)

  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

/**
 * Reads what is stored of what the user says.
 *
 * @param raw what is stored
 * @returns it, or undefined when it is none
 */
export function paceSetting(raw: unknown): PaceForm | undefined {
  const form = { ...FIRST_PACE, ...Object(raw) as PaceForm }

  return Object.values(form).every(Number.isFinite) ? form : undefined
}
