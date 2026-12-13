// A plane's servo outputs, as Methodic Configurator's plane_servo_setup sets them (7eec10ab): a function for each output from
// a plane's controls, its propulsion and, on a QuadPlane, its lift motors and their tilt; each output's travel, ArduPilot's or a
// safe one; which lift motors tilt; and whether a single or dual motor frame is a tailsitter or a bicopter. Pure.

/** The functions of a plane's controls (SERVOn_FUNCTION). */
export const CONTROLS: readonly number[] = [4, 19, 21, 77, 78, 79, 80, 24, 25, 2, 3, 26, 16, 17, 86, 87, 110]

/** The functions of a plane's propulsion. */
export const THROTTLES: readonly number[] = [70, 73, 74]

/** A QuadPlane's lift motors: Motor1 to Motor12. */
export const MOTORS: readonly number[] = [33, 34, 35, 36, 37, 38, 39, 40, 82, 83, 84, 85]

/** A QuadPlane's tilt servos. */
export const TILTS: readonly number[] = [41, 45, 46, 47, 75, 76]

/** Motor7, which drives the tail's yaw servo on a tricopter frame. */
const TAIL_SERVO = 39

/** Q_FRAME_CLASS of a tricopter, and of a single or dual motor frame. */
export const FRAME = { tri: 7, single: 10 } as const

/** The travels (MIN, TRIM, MAX): ArduPilot's, a safe one to start with, and a motor's. */
export const TRAVEL = {
  default: [1100, 1500, 1900], safe: [1400, 1500, 1600], motor: [1000, 1000, 2000],
} as const

/** A travel that can be chosen. */
export type Travel = 'default' | 'safe'

/** What a single or dual motor frame is. */
export type Single = 'tailsitter' | 'bicopter'

/** What is chosen. */
export interface ServoChoice {
  /** Each output's function, the first output's first. */
  functions: number[]
  /** Each output's travel. */
  travels: Travel[]
  /** The lift motors that tilt (1 for Motor1 …). */
  tilting: number[]
  /** What a single or dual motor frame is. */
  single: Single
}

/** A value of the vehicle's (undefined: it does not have it). */
export type Read = (name: string) => number | undefined

/**
 * Whether a function drives a motor or a throttle, which goes from 1000 to 2000.
 *
 * @param fn the function
 * @param frame Q_FRAME_CLASS
 * @returns true when it does
 */
export const isMotor = (fn: number, frame: number | undefined): boolean => (
  THROTTLES.includes(fn) || (MOTORS.includes(fn) && !(fn === TAIL_SERVO && frame === FRAME.tri)))

/**
 * The functions an output may be given: none, a plane's controls and propulsion, a QuadPlane's motors and tilt; and the one it
 * has, if that is none of them.
 *
 * @param quadplane whether it is a QuadPlane
 * @param current the function it has
 * @returns them, in order
 */
export function functionsFor(quadplane: boolean, current: number): number[] {
  const offered = [0, ...CONTROLS, ...THROTTLES, ...quadplane ? [...MOTORS, ...TILTS] : []]

  return offered.includes(current) ? offered : [...offered, current]
}

/**
 * The outputs there are: 16, and any higher one that has a function.
 *
 * @param read the vehicle's values
 * @returns their numbers (1 for SERVO1)
 */
export function outputsOf(read: Read): number[] {
  const all = Array.from({ length: 32 }, (_, i) => i + 1).filter(n => read(`SERVO${n}_FUNCTION`) !== undefined)

  return all.filter(n => n <= 16 || (read(`SERVO${n}_FUNCTION`) ?? 0) !== 0)
}

/**
 * The motors and throttles that are on more than one output.
 *
 * @param functions each output's function
 * @returns each such function, with its outputs (1 for SERVO1)
 */
export function twice(functions: readonly number[]): { fn: number, outputs: number[] }[] {
  const on = (fn: number): number[] => functions.flatMap((one, i) => (one === fn ? [i + 1] : []))

  return [...MOTORS, ...THROTTLES].map(fn => ({ fn, outputs: on(fn) })).filter(({ outputs }) => outputs.length > 1)
}

/**
 * The lift motors that may tilt: those on an output, but a tricopter's tail servo.
 *
 * @param functions each output's function
 * @param frame Q_FRAME_CLASS
 * @returns their numbers (1 for Motor1)
 */
export function tiltable(functions: readonly number[], frame: number | undefined): number[] {
  return MOTORS.filter(fn => functions.includes(fn) && isMotor(fn, frame)).map(fn => MOTORS.indexOf(fn) + 1)
}

/**
 * One output's function and, when it is used, its travel and direction.
 *
 * @param n the output's number
 * @param fn its function
 * @param travel its travel, when it is no motor
 * @param frame Q_FRAME_CLASS
 * @returns the values
 */
function outputOf(n: number, fn: number, travel: Travel, frame: number | undefined): [string, number][] {
  if (fn === 0) {
    return [[`SERVO${n}_FUNCTION`, 0]]
  }
  const [min, trim, max] = TRAVEL[isMotor(fn, frame) ? 'motor' : travel]

  const values = { FUNCTION: fn, MIN: min, TRIM: trim, MAX: max, REVERSED: 0 }

  return Object.entries(values).map(([field, value]) => [`SERVO${n}_${field}`, value])
}

/**
 * Each used output's function, travel and direction.
 *
 * @param choice what is chosen
 * @param outputs the outputs' numbers
 * @param frame Q_FRAME_CLASS
 * @returns the values
 */
function outputValues(choice: ServoChoice, outputs: readonly number[], frame: number | undefined): Record<string, number> {
  const { functions, travels } = choice

  return Object.fromEntries(outputs.flatMap((n, i) => outputOf(n, functions[i] ?? 0, travels[i] ?? 'default', frame)))
}

/**
 * A QuadPlane's tilt, and what its single or dual motor frame is: never a tailsitter and a tilt-rotor at once, as ArduPlane
 * does not start so.
 *
 * @param choice what is chosen
 * @param frame Q_FRAME_CLASS
 * @returns the values
 */
function tiltValues(choice: ServoChoice, frame: number | undefined): Record<string, number> {
  const tilts = choice.functions.some(fn => TILTS.includes(fn))
  const mask = choice.tilting.reduce((bits, motor) => bits | (1 << (motor - 1)), 0)
  if (frame === FRAME.single) {
    return choice.single === 'tailsitter'
      ? { Q_TAILSIT_ENABLE: 1, Q_TILT_ENABLE: 0 }
      : { Q_TAILSIT_ENABLE: 0, Q_TILT_ENABLE: 1, Q_TILT_TYPE: 3, Q_TILT_MASK: mask }
  }

  return tilts ? { Q_TILT_ENABLE: 1, Q_TILT_MASK: mask } : { Q_TILT_ENABLE: 0 }
}

/**
 * The values of what is chosen: those of the outputs and, on a QuadPlane, of its tilt; only those the vehicle has, and has
 * otherwise, so that nothing is written (nor a reboot asked for) for what stays as it is (Q_TILT_TYPE
 * and Q_TILT_MASK come once Q_TILT_ENABLE is written and the parameters are read again: then they are proposed too).
 *
 * @param choice what is chosen
 * @param outputs the outputs' numbers
 * @param read the vehicle's values
 * @returns the values, by name
 */
export function servoValues(choice: ServoChoice, outputs: readonly number[], read: Read): Record<string, number> {
  const frame = read('Q_FRAME_CLASS')
  const quadplane = (read('Q_ENABLE') ?? 0) > 0
  const all = { ...outputValues(choice, outputs, frame), ...quadplane ? tiltValues(choice, frame) : {} }

  return Object.fromEntries(Object.entries(all).filter(([name, value]) => ![undefined, value].includes(read(name))))
}
