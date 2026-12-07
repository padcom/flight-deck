// What the vehicle is asked to do besides arming, modes and taking off (Mission Planner's Actions, Payload and Servo tabs). Each
// command is sent once: one that is lost is told to the user, not sent again behind their back.
import type { ControlOutcome, VehicleAction } from '@flight-deck/contract'
import {
  ArdupilotmegaMavCmd, MavCmd, MavFrame, type MavLinkData, MavLinkError, MavModeFlag, SetGpsGlobalOrigin, SetMode,
  StatusText, SystemTime,
} from '@flight-deck/mavlink'
import { CommandCall, type ControlResult, VehicleControl } from '@flight-deck/vehicle'
import { type VehicleLink, outcomeOf } from './link'
import { DONE, answerOf, outcomeOfResult, refusal } from './outcomes'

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
  gimbal: ({ pitch, yaw, roll = 0, lock }) => (lock === true
    // (no rates; GIMBAL_MANAGER_FLAGS_YAW_LOCK)
    ? [MavCmd.DO_GIMBAL_MANAGER_PITCHYAW, [pitch, yaw, Number.NaN, Number.NaN, 16]]
    : [MavCmd.DO_MOUNT_CONTROL, [pitch, roll, yaw, 0, 0, 0, 2]]),
  picture: () => [MavCmd.DO_DIGICAM_CONTROL, [0, 0, 0, 0, 1]],
  servo: ({ channel, pulse }) => [MavCmd.DO_SET_SERVO, [channel, pulse]],
  relay: ({ relay, on }) => [MavCmd.DO_SET_RELAY, [relay, Number(on)]],
  // (the checks are passed over: 2989)
  forceArm: () => [MavCmd.COMPONENT_ARM_DISARM, [1, 2989]],
  abortLanding: () => [MavCmd.DO_GO_AROUND, []],
  altitude: ({ alt }) => [MavCmd.DO_CHANGE_ALTITUDE, [alt, MavFrame.GLOBAL_RELATIVE_ALT]],
  parachute: () => [MavCmd.DO_PARACHUTE, [2]],
  terminate: () => [MavCmd.DO_FLIGHTTERMINATION, [1]],
  engine: ({ on }) => [MavCmd.DO_ENGINE_CONTROL, [Number(on)]],
  batteryReset: () => [ArdupilotmegaMavCmd.BATTERY_RESET, [0xFFFF, 100]],
  aux: ({ function: what, position }) => [ArdupilotmegaMavCmd.DO_AUX_FUNCTION, [what, position]],
  mountMode: ({ mode }) => [MavCmd.DO_MOUNT_CONTROL, [0, 0, 0, 0, 0, 0, mode]],
  record: ({ on }) => [on ? MavCmd.VIDEO_START_CAPTURE : MavCmd.VIDEO_STOP_CAPTURE, []],
  formatCard: () => [MavCmd.STORAGE_FORMAT, [1, 1]],
  highLatency: ({ on }) => [MavCmd.CONTROL_HIGH_LATENCY, [Number(on)]],
  jumpTag: ({ tag }) => [MavCmd.DO_JUMP_TAG, [tag]],
  compassFromHeading: ({ heading }) => [MavCmd.FIXED_MAG_CAL_YAW, [heading]],
  // (76: ArduPilot's word for it)
  trustCalibration: ({ what }) => [MavCmd.PREFLIGHT_CALIBRATION, what === 'accel' ? [0, 0, 0, 0, 76] : [0, 76]],
  // (REBOOT_TO_MASS_STORAGE)
  massStorage: () => [MavCmd.PREFLIGHT_REBOOT_SHUTDOWN, [5]],
  // (0: Spektrum)
  bind: ({ kind }) => [MavCmd.START_RX_PAIR, [0, kind]],
  // (its word, without which it does nothing)
  bootloader: () => [ArdupilotmegaMavCmd.FLASH_BOOTLOADER, [0, 0, 0, 0, 290_876]],
  // (its words: 42, 24, 71, and 99 for the bootloader of the chip's ROM)
  dfu: () => [MavCmd.PREFLIGHT_REBOOT_SHUTDOWN, [42, 24, 71, 99]],
  resetParams: () => [MavCmd.PREFLIGHT_STORAGE, [2]],
  calibrate: ({ what }) => [MavCmd.PREFLIGHT_CALIBRATION, what === 'gyro' ? [1] : [0, 0, 1]],
}

/** The actions the vehicle's controls have already. */
const CONTROLS: By<[VehicleControl], Promise<ControlResult>> = {
  goto: ({ lat, lon, alt }, c) => c.reposition(lat, lon, alt),
  home: ({ lat, lon, alt }, c) => c.setHome(lat, lon, alt),
  speed: ({ speed, air }, c) => c.setSpeed(speed, air),
  prearm: (_, c) => c.runPrearmChecks(),
  emergencyStop: (_, c) => c.emergencyStopRetrying(),
}

// What is said to the vehicle with a message it does not answer.
const MESSAGES: By<[number], MavLinkData> = {
  // ArduPilot's safety switch is a mode: 1 holds the outputs safe
  safety: ({ on }, targetSystem) => Object.assign(new SetMode(), {
    targetSystem, baseMode: MavModeFlag.SAFETY_ARMED, customMode: Number(on),
  }),
  origin: ({ lat, lon, alt }, targetSystem) => Object.assign(new SetGpsGlobalOrigin(), {
    targetSystem, latitude: Math.round(lat * 1e7), longitude: Math.round(lon * 1e7), altitude: Math.round(alt * 1000),
  }),
  clock: () => Object.assign(new SystemTime(), { timeUnixUsec: BigInt(Date.now()) * 1000n }),
  note: ({ text }) => Object.assign(new StatusText(), { severity: 6, text: text.slice(0, 50) }),
}

/** What is refused while armed. */
const GROUNDED: ReadonlySet<VehicleAction['do']> = new Set([
  'calibrate',
  'formatCard',
  'compassFromHeading',
  'trustCalibration',
  'resetParams',
  'dfu',
  'bind',
  'bootloader',
  'massStorage',
])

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
  return GROUNDED.has(action.do) && link.vehicle(system).heartbeat?.armed !== false
}

/**
 * Sends the command of an action.
 *
 * @param call sends it
 * @param action the action
 * @returns the vehicle's answer
 */
function run(call: CommandCall, action: VehicleAction): Promise<number> {
  if (action.do === 'look') {
    const [x, y] = [action.lat, action.lon].map(degrees => Math.round(degrees * 1e7))

    return call.runInt(MavCmd.DO_SET_ROI_LOCATION, { frame: MavFrame.GLOBAL_RELATIVE_ALT_INT, x: x!, y: y!, z: action.alt })
  }
  const [command, params] = (COMMANDS[action.do] as (a: VehicleAction) => [number, number[]])(action)

  return call.run(command, params)
}

/**
 * Does an action.
 *
 * @param to the vehicle
 * @param to.conn the connection to it
 * @param to.target its address
 * @param action what to do
 * @returns how it went
 */
async function perform(to: NonNullable<ReturnType<Rig['connection']>>, action: VehicleAction): Promise<ControlOutcome> {
  const message = MESSAGES[action.do] as ((a: VehicleAction, system: number) => MavLinkData) | undefined
  if (message !== undefined) {
    await to.conn.send(message(action, to.target.system))

    return DONE
  }
  const control = CONTROLS[action.do] as ((a: VehicleAction, c: VehicleControl) => Promise<ControlResult>) | undefined
  const call = new CommandCall(to.conn, to.target, { timeoutMs: action.do === 'bootloader' ? 25_000 : 2000, retries: 0 })

  return control === undefined
    ? outcomeOfResult(await answerOf(() => run(call, action)))
    : controlled(() => control(action, new VehicleControl(to.conn, to.target)))
}

/**
 * Has a vehicle do something.
 *
 * @param link the link
 * @param action what
 * @param system the vehicle (default: the selected one)
 * @returns how it went
 */
export function act(link: Rig, action: VehicleAction, system?: number): Promise<ControlOutcome> {
  const to = link.connection(system)
  if (to === null) {
    return Promise.resolve(refusal('vehicle.notConnected'))
  }
  if (refused(link, action, system)) {
    return Promise.resolve(refusal('action.reason.armed'))
  }

  return perform(to, action)
}
