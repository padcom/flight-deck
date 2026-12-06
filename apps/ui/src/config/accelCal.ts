// What the accelerometer calibration page shows (Mission Planner's ConfigAccelerometerCalibration): the six positions the
// vehicle asks for, in its order, each waiting, asked for now, or done; and the words of where the calibration is.
import type { AccelCalState } from '@flight-deck/contract'

/** The positions, in the order the vehicle asks for them, with the key of their words. */
export const ACCEL_POSITIONS = [
  { position: 1, key: 'level' },
  { position: 2, key: 'left' },
  { position: 3, key: 'right' },
  { position: 4, key: 'noseDown' },
  { position: 5, key: 'noseUp' },
  { position: 6, key: 'back' },
] as const

/** Where one position is in the calibration. */
export type PositionMark = 'waiting' | 'current' | 'done'

/**
 * Where a position is.
 *
 * @param state the calibration
 * @param position the position
 * @returns its mark
 */
export function positionMark(state: AccelCalState, position: number): PositionMark {
  if (state.done.includes(position)) {
    return 'done'
  }

  return state.position === position ? 'current' : 'waiting'
}

/**
 * The key of a position's words.
 *
 * @param position the position (1 to 6)
 * @returns the key, `level` for one that is none
 */
export function positionKey(position: number | null): string {
  return ACCEL_POSITIONS.find(p => p.position === position)?.key ?? 'level'
}

/**
 * The words of where the calibration is: their key (under `setup.accel.phase`) and parameters.
 *
 * @param state the calibration
 * @returns the key and the key of the position's words (for `{where}`)
 */
export function accelWords(state: AccelCalState): { key: string, where: string } {
  return { key: `setup.accel.phase.${state.phase}`, where: `setup.accel.position.${positionKey(state.position)}` }
}
