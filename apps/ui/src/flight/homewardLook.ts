// How it is said whether the vehicle can still get home.
import type { VehicleState } from '@flight-deck/contract'
import { timeText } from '../plan/pace'
import type { Tone } from './health'
import { type Homeward, type Level, isReturning, levelIn } from './homeward'

/** How each level is drawn. */
const TONES: Readonly<Record<Level, Tone>> = { fine: 'default', soon: 'warn', now: 'error', out: 'error' }

/** The alarms of the levels that have one. */
const ALARMS: Partial<Record<Level, string>> = { now: 'flight.alarm.turnBack', out: 'flight.alarm.outOfReach' }

/**
 * Whether the vehicle can still get home, as the HUD says it.
 *
 * @param homeward whether
 * @param say a message's words
 * @returns the words and their tone
 */
export function homewardLook(homeward: Homeward, say: (key: string) => string): { text: string, tone: Tone } {
  if ('unknown' in homeward) {
    return { text: homeward.unknown === 'place' ? '—' : say(`flight.home.${homeward.unknown}`), tone: 'default' }
  }
  const { level, seconds } = homeward

  return { text: ALARMS[level] === undefined ? timeText(seconds) : say(`flight.home.${level}`), tone: TONES[level] }
}

/**
 * The alarm of a vehicle that can't stay out any longer, and doesn't return already.
 *
 * @param homeward whether it can still get home
 * @param state the vehicle
 * @returns the alarm, or none
 */
export function homewardAlarms(homeward: Homeward | null, state: VehicleState): { key: string }[] {
  const level = levelIn(homeward)
  const key = level === null ? undefined : ALARMS[level]

  return key === undefined || isReturning(state) ? [] : [{ key }]
}
