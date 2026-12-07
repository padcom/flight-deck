// What the vehicle is asked to do besides arming, modes and taking off (Mission Planner's Actions, Payload and Servo tabs). Each
// command is sent once: one that is lost is told to the user, not sent again behind their back.
import type { ControlOutcome, VehicleAction } from '@flight-deck/contract'
import { MavCmd, MavFrame, MavLinkError } from '@flight-deck/mavlink'
import { CommandCall, type ControlResult, VehicleControl } from '@flight-deck/vehicle'
import { type VehicleLink, outcomeOf } from './link'
import { answerOf, outcomeOfResult, refusal } from './outcomes'

/** The actions of a name. */
type Of<D> = Extract<VehicleAction, { do: D }> extends never ? Named<D> : Extract<VehicleAction, { do: D }>

/** The actions that share a shape with others, by one name of theirs. */
type Named<D> = VehicleAction & { do: D }

/** What an action is done with. */
type Rig = Pick<VehicleLink, 'connection' | 'vehicle'>

/** What is made of each action, by its name. */
type By<Made extends unknown[], Result> = { [D in VehicleAction['do']]?: (...a: [Of<D>, ...Made]) => Result }

/** The actions that are a command with numbers: the command and its parameters. */
const COMMANDS: By<[], [command: number, params: number[]]> = {
  missionStart: () => [MavCmd.MISSION_START, []],
  missionCurrent: ({ seq, restart }) => [MavCmd.DO_SET_MISSION_CURRENT, [seq, Number(restart)]],
  pause: () => [MavCmd.DO_PAUSE_CONTINUE, [0]],
  continue: () => [MavCmd.DO_PAUSE_CONTINUE, [1]],
  homeHere: () => [MavCmd.DO_SET_HOME, [1]],
  lookAhead: () => [MavCmd.DO_SET_ROI_NONE, []],
  // MAV_MOUNT_MODE_MAVLINK_TARGETING
  gimbal: ({ pitch, yaw }) => [MavCmd.DO_MOUNT_CONTROL, [pitch, 0, yaw, 0, 0, 0, 2]],
  picture: () => [MavCmd.DO_DIGICAM_CONTROL, [0, 0, 0, 0, 1]],
  servo: ({ channel, pulse }) => [MavCmd.DO_SET_SERVO, [channel, pulse]],
  relay: ({ relay, on }) => [MavCmd.DO_SET_RELAY, [relay, Number(on)]],
  calibrate: ({ what }) => [MavCmd.PREFLIGHT_CALIBRATION, what === 'gyro' ? [1] : [0, 0, 1]],
}

/** The actions that have a place: the command, and what the altitude is counted from. */
const PLACED = {
  look: [MavCmd.DO_SET_ROI_LOCATION, MavFrame.GLOBAL_RELATIVE_ALT_INT],
  home: [MavCmd.DO_SET_HOME, MavFrame.GLOBAL_INT],
} as const

/** The actions the vehicle's controls have already. */
const CONTROLS: By<[VehicleControl], Promise<ControlResult>> = {
  goto: ({ lat, lon, alt }, c) => c.reposition(lat, lon, alt),
  speed: ({ speed }, c) => c.setSpeed(speed),
  emergencyStop: (_, c) => c.emergencyStopRetrying(),
}

/**
 * Runs a control, its refusal to send what makes no sense told as one.
 *
 * @param work the control
 * @returns how it went
 */
async function controlled(work: () => Promise<ControlResult>): Promise<ControlOutcome> {
  try {
    return outcomeOf(await work())
  } catch (error) {
    if (error instanceof MavLinkError) {
      return refusal('action.reason.invalid')
    }
    throw error
  }
}

/**
 * Whether an action may not be done now.
 *
 * @param link the link
 * @param action the action
 * @param system the vehicle
 * @returns true when it may not
 */
function refused(link: Rig, action: VehicleAction, system: number | undefined): boolean {
  return action.do === 'calibrate' && link.vehicle(system).heartbeat?.armed !== false
}

/**
 * Sends the command of an action.
 *
 * @param call sends it
 * @param action the action
 * @returns the vehicle's answer
 */
function run(call: CommandCall, action: VehicleAction): Promise<number> {
  if (action.do === 'look' || action.do === 'home') {
    const [x, y] = [action.lat, action.lon].map(degrees => Math.round(degrees * 1e7))
    const [command, frame] = PLACED[action.do]

    return call.runInt(command, { frame, x: x!, y: y!, z: action.alt })
  }
  const [command, params] = (COMMANDS[action.do] as (a: VehicleAction) => [number, number[]])(action)

  return call.run(command, params)
}

/**
 * Has a vehicle do something.
 *
 * @param link the link
 * @param action what
 * @param system the vehicle (default: the selected one)
 * @returns how it went
 */
export async function act(link: Rig, action: VehicleAction, system?: number): Promise<ControlOutcome> {
  const to = link.connection(system)
  if (to === null) {
    return refusal('vehicle.notConnected')
  }
  if (refused(link, action, system)) {
    return refusal('action.reason.armed')
  }
  const control = CONTROLS[action.do] as ((a: VehicleAction, c: VehicleControl) => Promise<ControlResult>) | undefined
  const call = new CommandCall(to.conn, to.target, { timeoutMs: 2000, retries: 0 })

  return control === undefined
    ? outcomeOfResult(await answerOf(() => run(call, action)))
    : controlled(() => control(action, new VehicleControl(to.conn, to.target)))
}
