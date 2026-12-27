// What has to be done before a vehicle can be armed and driven or flown at all, by the kind of vehicle: the steps of Setup's
// first page. What ArduPilot refuses to arm without is read from the vehicle's parameters as its own checks read them (AP_Arming
// and the vehicles', AP_InertialSensor, Compass, AP_Motors, AP_MotorsHeli, AP_MotorsUGV: 4.4 to 4.8); what no parameter can tell,
// such as the way a motor turns, is for the user to look at. Pure.
import { CONTROLS, MOTORS, type Read, THROTTLES } from '../wizard/planeServos'
import { type Firmware, holds } from './pages'

/** How a step is: done, not done, or for the user to look at (no parameter says it). */
export type StepStatus = 'done' | 'todo' | 'check'

/** A step; its words are `setup.firstUse.step.<id>`. */
export interface Step {
  /** Its name. */
  id: string
  /** How it is. */
  status: StepStatus
  /** The page where it is done. */
  page?: string
  /** Without a page: the parameter that does it. */
  param?: string
}

/** The kinds of vehicle that have steps of their own. */
type Kind = 'heli' | 'copter' | 'quadplane' | 'plane' | 'rover' | 'sub'

/** What an auxiliary switch does (RCn_OPTION): the motor interlock, and what disarms. */
const INTERLOCK = 32
const DISARMS = [31, 81, 153, 165]

/** What a joystick's button does (BTNn_FUNCTION) that disarms: arm or disarm in turn, and disarm. */
const DISARM_BUTTONS = [2, 4]

/** COMPASS_LEARN when the offsets are learnt in flight. */
const LEARNT_IN_FLIGHT = 3

/** The factory's travel of a channel: a radio that was calibrated has another. */
const FACTORY = { min: 1100, max: 1900 }

/** What ArduPilot takes a calibrated channel's travel to reach. */
const REACH = { min: 1300, max: 1700 }

/** How many motors each frame class has (FRAME_CLASS, Q_FRAME_CLASS); others: at least one. */
const MOTOR_COUNT: Readonly<Record<number, number>> = { 1: 4, 2: 6, 3: 8, 4: 8, 5: 6, 12: 12, 14: 10 }

/** The functions of a rover's outputs (SERVOn_FUNCTION). */
const DRIVE = { steering: 26, throttle: 70, left: 73, right: 74, scripting: 94 }

/** The page where the outputs are assigned. */
const OUTPUTS = 'setup.servo-output'

/**
 * The status of what is done or not.
 *
 * @param is whether it is done
 * @returns the status
 */
const doneIf = (is: boolean): StepStatus => (is ? 'done' : 'todo')

/**
 * What is wrong for sure, or else is to be looked at.
 *
 * @param wrong whether it is wrong
 * @returns the status
 */
const checkUnless = (wrong: boolean): StepStatus => (wrong ? 'todo' : 'check')

/**
 * The values of the parameters of a row of names, those the vehicle has.
 *
 * @param read a parameter's value
 * @param count how many there may be
 * @param nameOf the name by its number, from 0
 * @returns the values
 */
function valuesOf(read: Read, count: number, nameOf: (n: number) => string): number[] {
  return Array.from({ length: count }, (_, n) => read(nameOf(n))).filter(value => value !== undefined)
}

/**
 * The functions the outputs have.
 *
 * @param read a parameter's value
 * @returns them
 */
const functionsOf = (read: Read): number[] => valuesOf(read, 32, n => `SERVO${n + 1}_FUNCTION`)

/**
 * What the radio's switches do.
 *
 * @param read a parameter's value
 * @returns it
 */
const switchesOf = (read: Read): number[] => valuesOf(read, 16, n => `RC${n + 1}_OPTION`)

/**
 * Whether the three offsets of a sensor are all zero, as before its calibration.
 *
 * @param read a parameter's value
 * @param prefix the parameters' name but for the axis
 * @returns true when they are
 */
const unset = (read: Read, prefix: string): boolean => ['X', 'Y', 'Z'].every(axis => (read(`${prefix}${axis}`) ?? 0) === 0)

/**
 * The accelerometers: every one there is has offsets.
 *
 * @param read a parameter's value
 * @returns the step
 */
function accel(read: Read): Step {
  const others = ['2', '3'].filter(n => (read(`INS_ACC${n}_ID`) ?? 0) !== 0)
  const all = ['', ...others].every(n => !unset(read, n === '' ? 'INS_ACCOFFS_' : `INS_ACC${n}OFFS_`))

  return { id: 'accel', page: 'setup.accel-calibration', status: read('INS_ACCOFFS_X') === undefined ? 'check' : doneIf(all) }
}

/**
 * Whether the vehicle uses a compass that has to be calibrated.
 *
 * @param read a parameter's value
 * @param kind the kind of vehicle
 * @returns true when it does
 */
function needsCompass(read: Read, kind: Kind): boolean {
  const off = ['COMPASS_ENABLE', 'COMPASS_USE'].some(name => read(name) === 0)
  // (a copter has to have it calibrated all the same)
  const learns = read('COMPASS_LEARN') === LEARNT_IN_FLIGHT && !['copter', 'heli'].includes(kind)

  return !off && !learns
}

/**
 * The compasses in use, by the number their offsets have ('' for the first): COMPASS_USEn goes by the order of priority.
 *
 * @param read a parameter's value
 * @returns the numbers
 */
function compassesOf(read: Read): string[] {
  const numbers = ['', '2', '3']
  const ids = numbers.map((n, at) => ({
    use: read(`COMPASS_USE${n}`) !== 0, id: read(`COMPASS_PRIO${at + 1}_ID`) ?? read(`COMPASS_DEV_ID${n}`),
  }))
  const used = ids.filter(({ use, id }) => use && id !== undefined && id !== 0).map(({ id }) => id)

  return numbers.filter(n => used.includes(read(`COMPASS_DEV_ID${n}`)))
}

/**
 * Whether the compasses in use are calibrated.
 *
 * @param read a parameter's value
 * @returns true when there is one, and they all have offsets
 */
function calibrated(read: Read): boolean {
  const compasses = compassesOf(read)

  return compasses.length > 0 && compasses.every(n => !unset(read, `COMPASS_OFS${n}_`))
}

/**
 * The compasses: those in use have offsets.
 *
 * @param read a parameter's value
 * @param kind the kind of vehicle
 * @returns the step, or none for a vehicle that uses no compass
 */
function compass(read: Read, kind: Kind): Step[] {
  if (!needsCompass(read, kind)) {
    return []
  }
  const page = read('COMPASS_PRIO1_ID') === undefined ? 'setup.compass-legacy' : 'setup.compass'

  return [{ id: 'compass', page, status: read('COMPASS_DEV_ID') === undefined ? 'check' : doneIf(calibrated(read)) }]
}

/**
 * The radio: the channels of the sticks have the travel of a calibrated one.
 *
 * @param read a parameter's value
 * @param sticks the sticks used, as RCMAP_ names them, with their usual channel
 * @returns the step
 */
function radio(read: Read, sticks: Readonly<Record<string, number>>): Step {
  const channels = Object.entries(sticks).map(([stick, usual]) => read(`RCMAP_${stick}`) ?? usual)
  const travels = channels.map(n => ({ min: read(`RC${n}_MIN`), max: read(`RC${n}_MAX`) }))
  const known = travels.filter((travel): travel is { min: number, max: number } => (
    travel.min !== undefined && travel.max !== undefined))
  const reach = known.every(({ min, max }) => min <= REACH.min && max >= REACH.max)
  const factory = known.every(({ min, max }) => min === FACTORY.min && max === FACTORY.max)

  return { id: 'radio', page: 'setup.radio-calibration', status: known.length === 0 ? 'check' : doneIf(reach && !factory) }
}

/** The sticks that steer what flies, and what drives. */
const FLYING = { ROLL: 1, PITCH: 2, THROTTLE: 3, YAW: 4 }
const DRIVING = { ROLL: 1, THROTTLE: 3 }

/**
 * The motors' outputs: every motor of the frame has one.
 *
 * @param read a parameter's value
 * @param frame the frame class
 * @returns the step
 */
function motors(read: Read, frame: number): Step {
  const functions = functionsOf(read)
  const count = MOTOR_COUNT[frame]
  const all = count === undefined
    ? MOTORS.some(motor => functions.includes(motor))
    : MOTORS.slice(0, count).every(motor => functions.includes(motor))

  return { id: 'motors', page: OUTPUTS, status: functions.length === 0 ? 'check' : doneIf(all) }
}

/** The motors' places and the way they turn. */
const SPIN: Step = { id: 'spin', page: 'setup.motor-test', status: 'check' }

/**
 * A rover's outputs, as its firmware checks them: throttle and steering, two sides, or a motor to each wheel.
 *
 * @param read a parameter's value
 * @returns whether they are assigned
 */
function drives(read: Read): boolean {
  const functions = functionsOf(read)
  const has = (fn: number): boolean => functions.includes(fn)
  const pushed = read('SAIL_ENABLE') === 1 || has(DRIVE.throttle)
  const any = [DRIVE.steering, DRIVE.left, DRIVE.scripting, ...MOTORS].some(fn => has(fn))

  return any && has(DRIVE.left) === has(DRIVE.right) && pushed === has(DRIVE.steering)
}

/**
 * What a helicopter's rotor needs: the blades' angles measured, and a way to control its speed.
 *
 * @param read a parameter's value
 * @returns whether something is still as it came
 */
function rotorUnset(read: Read): boolean {
  return read('H_RSC_MODE') === 0 || read('H_COL_ANG_MIN') === -90 || read('H_COL_ANG_MAX') === 90
}

/**
 * Whether a submarine has something that disarms it.
 *
 * @param read a parameter's value
 * @returns true when it has
 */
function disarms(read: Read): boolean {
  const buttons = [...valuesOf(read, 32, n => `BTN${n}_FUNCTION`), ...valuesOf(read, 32, n => `BTN${n}_SFUNCTION`)]

  return buttons.some(fn => DISARM_BUTTONS.includes(fn)) || switchesOf(read).some(option => DISARMS.includes(option))
}

/**
 * A plane's outputs: some control or throttle is assigned; which way the surfaces move is to be looked at.
 *
 * @param read a parameter's value
 * @returns the step
 */
function surfaces(read: Read): Step {
  const functions = functionsOf(read)
  const none = functions.length > 0 && ![...CONTROLS, ...THROTTLES].some(fn => functions.includes(fn))

  return { id: 'surfaces', page: OUTPUTS, status: checkUnless(none) }
}

/** The steps of each kind of vehicle, in the order they are done. */
const STEPS: Readonly<Record<Kind, (read: Read) => Step[]>> = {
  copter: read => [
    { id: 'frame', page: 'setup.frame-type', status: doneIf(read('FRAME_CLASS') !== 0) },
    accel(read),
    ...compass(read, 'copter'),
    radio(read, FLYING),
    motors(read, read('FRAME_CLASS') ?? 0),
    SPIN,
  ],
  heli: read => [
    { id: 'rotor', page: 'setup.heli-setup', status: checkUnless(rotorUnset(read)) },
    accel(read),
    ...compass(read, 'heli'),
    radio(read, FLYING),
    { id: 'interlock', page: 'setup.channel-actions', status: doneIf(switchesOf(read).includes(INTERLOCK)) },
  ],
  quadplane: read => [
    { id: 'frameCheck', param: 'Q_FRAME_CLASS', status: checkUnless(read('Q_FRAME_CLASS') === 0) },
    accel(read),
    ...compass(read, 'quadplane'),
    radio(read, FLYING),
    surfaces(read),
    motors(read, read('Q_FRAME_CLASS') ?? 0),
    SPIN,
  ],
  plane: read => [accel(read), ...compass(read, 'plane'), radio(read, FLYING), surfaces(read)],
  rover: read => [
    accel(read),
    ...compass(read, 'rover'),
    radio(read, DRIVING),
    { id: 'drive', page: OUTPUTS, status: functionsOf(read).length === 0 ? 'check' : doneIf(drives(read)) },
    SPIN,
  ],
  sub: read => [
    { id: 'frameCheck', param: 'FRAME_CONFIG', status: 'check' },
    accel(read),
    ...compass(read, 'sub'),
    { id: 'disarm', param: 'BTN0_FUNCTION', status: doneIf(disarms(read)) },
    SPIN,
  ],
}

/**
 * The kind of a vehicle.
 *
 * @param type its MAV_TYPE
 * @param read a parameter's value
 * @returns the kind, or undefined for one without steps
 */
function kindOf(type: number | null, read: Read): Kind | undefined {
  const kinds: readonly (Kind & Firmware)[] = ['heli', 'copter', 'plane', 'rover', 'sub']
  const kind = kinds.find(one => holds({ firmware: [one] }, { type, has: () => false }))

  return kind === 'plane' && (read('Q_ENABLE') ?? 0) > 0 ? 'quadplane' : kind
}

/**
 * What has to be done before a vehicle can be armed and driven or flown.
 *
 * @param type its MAV_TYPE (null: none heard)
 * @param read a parameter's value
 * @returns the steps, in the order they are done
 */
export function firstSteps(type: number | null, read: Read): Step[] {
  const kind = kindOf(type, read)

  return kind === undefined ? [] : STEPS[kind](read)
}
