// How the answer of a calibration command is told to the UI: a MAV_RESULT (or none, when the vehicle did not answer in time)
// as a ControlOutcome, and the preconditions every calibration shares (a vehicle, disarmed, nothing else running).
import type { ControlOutcome } from '@flight-deck/contract'
import { MavLinkError, MavResult } from '@flight-deck/mavlink'
import { resultName } from '@flight-deck/vehicle'

/** The outcome of a request that went through. */
export const DONE: ControlOutcome = { ok: true }

/**
 * A refusal, as a message key of the UI.
 *
 * @param reasonKey the key
 * @param reasonParams its parameters
 * @returns the outcome
 */
export function refusal(reasonKey: string, reasonParams?: Record<string, string | number>): ControlOutcome {
  return reasonParams === undefined ? { ok: false, reasonKey } : { ok: false, reasonKey, reasonParams }
}

/**
 * The MAV_RESULT of a command, or null when the vehicle did not answer it (a MavLinkError: a timeout, the link gone).
 *
 * @param work what sends it
 * @returns the result, or null
 */
export async function answerOf(work: () => Promise<number>): Promise<number | null> {
  try {
    return await work()
  } catch (error) {
    if (error instanceof MavLinkError) {
      return null
    }
    throw error
  }
}

/**
 * A MAV_RESULT (or none) as the UI hears it.
 *
 * @param result the result, null for no answer
 * @returns the outcome
 */
export function outcomeOfResult(result: number | null): ControlOutcome {
  if (result === null) {
    return refusal('cal.reason.noAnswer')
  }

  return result === MavResult.ACCEPTED ? DONE : refusal('vehicle.refused', { result: resultName(result) })
}
