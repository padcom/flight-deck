// The vehicle's Lua scripts: stopping them, and starting them again. (Mission Planner's Script REPL has nothing to talk to since
// ArduPilot took its end out.)
import type { ControlOutcome } from '@flight-deck/contract'
import { ArdupilotmegaMavCmd, ScriptingCmd } from '@flight-deck/mavlink'
import { CommandCall } from '@flight-deck/vehicle'
import type { CalibrationLink } from './calibration'
import { answerOf, outcomeOfResult, refusal } from './outcomes'

/**
 * Whether the vehicle is known to be disarmed.
 *
 * @param link the link
 * @returns true when it is
 */
function disarmed(link: CalibrationLink): boolean {
  return link.vehicle().heartbeat?.armed === false
}

/**
 * Stops the scripts: a script may be what flies the vehicle, so never while it is armed.
 *
 * @param link the link
 * @param restart whether they start again
 * @returns how it went
 */
export async function stopScripts(link: CalibrationLink, restart: boolean): Promise<ControlOutcome> {
  const at = link.connection()
  if (at === null || !disarmed(link)) {
    return refusal('scripting.reason.armed')
  }
  const call = new CommandCall(at.conn, at.target)
  const what = restart ? ScriptingCmd.STOP_AND_RESTART : ScriptingCmd.STOP

  return outcomeOfResult(await answerOf(() => call.run(ArdupilotmegaMavCmd.SCRIPTING, [what])))
}
