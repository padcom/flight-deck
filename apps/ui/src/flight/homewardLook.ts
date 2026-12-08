// How it is said that the vehicle can hardly get home any more.
import type { VehicleState } from '@flight-deck/contract'
import { type Homeward, type Level, isReturning, levelIn } from './homeward'

/** The alarms of the levels that have one. */
const ALARMS: Partial<Record<Level, string>> = { now: 'flight.alarm.turnBack', out: 'flight.alarm.outOfReach' }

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
