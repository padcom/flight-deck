// The checks before a flight: those the app makes itself of what the vehicle says, and the user's own, which they tick. Pure.
import type { VehicleState } from '@flight-deck/contract'
import { type Condition, meets } from './conditions'
import { quickField } from './fields'

/** How a check stands. */
export type Standing = 'good' | 'bad' | 'unknown'

/** A check the app makes. */
export interface Check {
  /** Its name. */
  id: string
  /** How it stands. */
  standing: Standing
  /** What it was made of, as text. */
  text: string
}

/** How old what is checked may be (ms). */
const FRESH_MS = 5000

/** The least satellites, the most HDOP and EKF variance, and the least battery (%) for a flight. */
const LIMITS = { satellites: 8, hdop: 1.5, ekf: 0.8, battery: 50 }

/**
 * A check of a number.
 *
 * @param id its name
 * @param value the number
 * @param good whether a number is good
 * @returns the check
 */
function ofNumber(id: string, value: number | null | undefined, good: (value: number) => boolean): Check {
  return typeof value === 'number'
    ? { id, standing: good(value) ? 'good' : 'bad', text: String(Math.round(value * 100) / 100) }
    : { id, standing: 'unknown', text: '' }
}

/**
 * The worst of the EKF's variances.
 *
 * @param s the vehicle's state
 * @returns it, or undefined when none is known
 */
function worstEkf(s: VehicleState): number | undefined {
  const all = ['ekfVelocity', 'ekfHorizontal', 'ekfVertical', 'ekfCompass'].map(name => s.values[name])
    .filter(value => typeof value === 'number')

  return all.length === 0 ? undefined : Math.max(...all)
}

/**
 * How long ago the vehicle was heard (the clock it is asked with may be a little behind).
 *
 * @param s its state
 * @param now the time now (ms)
 * @returns seconds, or undefined when it never was
 */
function heardAgo(s: VehicleState, now: number): number | undefined {
  return s.heartbeat === null ? undefined : Math.max(0, now - s.heartbeat.at) / 1000
}

/**
 * The checks of the GPS.
 *
 * @param gps what it says
 * @returns the checks
 */
function gpsChecks(gps: Partial<NonNullable<VehicleState['gps']>>): Check[] {
  return [
    ofNumber('gpsFix', gps.fix, fix => fix >= 3),
    ofNumber('satellites', gps.satellites, count => count >= LIMITS.satellites),
    ofNumber('hdop', gps.hdop, hdop => hdop <= LIMITS.hdop),
  ]
}

/**
 * The checks of a vehicle.
 *
 * @param s the vehicle's state
 * @param now the time now (ms)
 * @returns the checks
 */
export function checksOf(s: VehicleState, now: number): Check[] {
  return [
    ofNumber('link', heardAgo(s, now), seconds => seconds * 1000 < FRESH_MS),
    ...gpsChecks(s.gps ?? {}),
    ofNumber('ekf', worstEkf(s), variance => variance <= LIMITS.ekf),
    ofNumber('battery', s.battery?.remaining, percent => percent >= LIMITS.battery),
    { id: 'home', standing: s.home === null ? 'unknown' : 'good', text: '' },
  ]
}

/** What the name of a check of a parameter begins with. */
export const PARAM = 'param:'

/** A check of the user's own on a number. */
export interface OwnCheck extends Condition {
  /** How it stands. */
  standing: Standing
  /** The number, as text. */
  text: string
}

/**
 * A check of the user's own on a value or a parameter.
 *
 * @param check the check
 * @param s the vehicle's state
 * @param param a parameter's value, if the vehicle has it
 * @returns how it stands
 */
export function ownCheck(check: Condition, s: VehicleState, param: (name: string) => number | undefined): OwnCheck {
  const value = check.field.startsWith(PARAM) ? param(check.field.slice(PARAM.length)) : quickField(check.field)?.read(s)

  return { ...check, ...ofNumber('', value, number => meets(number, check.side, check.limit)) }
}
