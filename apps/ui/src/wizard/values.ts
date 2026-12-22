// The values the wizard proposes: those a step always has, and those worked out from what the vehicle is made of: a
// multicopter's as Methodic Configurator does (configuration_steps_ArduCopter.json, battery_cell_voltages.py; GPL-3.0-or-later),
// the others' as ArduPilot's guides say. One that can't be worked out (a part is not known) is not proposed. Pure.
import { initialTune } from '../config/initialTune'
import type { Kind, Step, StepChange } from './steps'

/** What the vehicle is made of; null or '' for what is not known. */
export interface Parts {
  /** The kind of vehicle, when none is connected: a Kind ('' for a multicopter). */
  vehicle: string
  /** The propellers' diameter (inches). */
  prop: number | null
  /** The battery's cells. */
  cells: number | null
  /** Its chemistry. */
  chemistry: string
  /** Its capacity (mAh). */
  capacity: number | null
  /** The motors' poles. */
  poles: number | null
  /** Whether the ESCs tell how fast the motors turn: 'yes' or 'no'. */
  esc: string
  /** The flight controller's processor: 'f4' or 'faster'. */
  mcu: string
  /** A plane's stall speed (m/s). */
  stall: number | null
  /** A plane's cruise speed (m/s). */
  cruise: number | null
  /** A helicopter's main rotor's diameter (m). */
  rotor: number | null
  /** A rover's body: 'car' or 'boat'. */
  body: string
  /** How a rover steers: 'normal' or 'skid'. */
  steering: string
  /** Whether a plane takes off and lands vertically (a QuadPlane): 'yes' or 'no'. */
  vtol: string
}

/** Nothing known. */
export const NO_PARTS: Readonly<Parts> = {
  vehicle: '', prop: null, cells: null, chemistry: 'lipo', capacity: null, poles: null, esc: '', mcu: '', stall: null,
  cruise: null, rotor: null, body: '', steering: '', vtol: '',
}

/** What each kind of vehicle is asked about. */
export const PARTS_OF: Readonly<Record<Kind, readonly (keyof Parts)[]>> = {
  copter: ['prop', 'cells', 'chemistry', 'capacity', 'poles', 'esc', 'mcu'],
  plane: ['vtol', 'stall', 'cruise', 'cells', 'chemistry', 'capacity'],
  rover: ['body', 'steering', 'cells', 'chemistry', 'capacity'],
  heli: ['rotor', 'cells', 'chemistry', 'capacity'],
}

/** A cell's volts: full, to arm, low, critical and empty. */
export const CELLS: Readonly<Record<string, readonly [number, number, number, number, number]>> = {
  lipo: [4.2, 3.8, 3.6, 3.3, 3.2], lipoHv: [4.35, 3.9, 3.6, 3.3, 3.2], liIon: [4.1, 3.6, 3.1, 2.8, 2.7],
}

/** The vehicle's value of a parameter (undefined: it has none). */
export type Read = (name: string) => number | undefined

/** Values by parameter; undefined for one that can't be worked out. */
type Values = Record<string, number | undefined>

/**
 * A value worked out from another, if that is known.
 *
 * @param value the other
 * @param work works it out
 * @returns it
 */
function from(value: number | null | undefined, work: (value: number) => number): number | undefined {
  return value === null || value === undefined || value <= 0 ? undefined : Number(work(value).toFixed(4))
}

/**
 * The battery's values.
 *
 * @param parts the parts
 * @returns the values
 */
function battery(parts: Parts): Values {
  const { cells, chemistry, capacity } = parts
  const [full, arm, low, critical, empty] = (CELLS[chemistry] ?? []).map(volts => from(cells, n => n * volts))

  return {
    BATT_ARM_VOLT: arm, BATT_LOW_VOLT: low, BATT_CRT_VOLT: critical, MOT_BAT_VOLT_MAX: full, MOT_BAT_VOLT_MIN: empty,
    BATT_CAPACITY: from(capacity, n => n), BATT_LOW_MAH: from(capacity, n => Math.round(n / 5)),
  }
}

/**
 * The attitude control's first values.
 *
 * @param parts the parts
 * @param read the vehicle's values
 * @returns the values
 */
function attitude(parts: Parts, read: Read): Values {
  const { prop } = parts
  if (prop === null || prop <= 0) {
    return {}
  }
  const tune = initialTune({ prop, cells: 1, full: 1, empty: 1, flame: false, safety: false }, name => read(name) !== undefined)
  const yaw = Math.max(8000, Math.round((36000 - 900 * prop) / 100) * 100)

  return { ...Object.fromEntries(tune), ATC_ANG_YAW_P: Number((yaw / 6000).toFixed(1)) }
}

/** How MOT_PWM_TYPE says that the ESCs are analogue. */
const ANALOGUE = [0, 3, 8, 9]

/**
 * The ESCs' values.
 *
 * @param _ the parts
 * @param read the vehicle's values
 * @returns the values
 */
function escs(_: Parts, read: Read): Values {
  const type = read('MOT_PWM_TYPE')

  return type === undefined || ANALOGUE.includes(type) ? {} : { MOT_PWM_MIN: 1000, MOT_PWM_MAX: 2000 }
}

/**
 * The motors' values.
 *
 * @param parts the parts
 * @returns the values
 */
const motors = (parts: Parts): Values => (parts.esc === 'yes' ? { SERVO_BLH_POLES: from(parts.poles, n => n) } : {})

/**
 * The first notch filter's values.
 *
 * @param parts the parts
 * @param read the vehicle's values
 * @returns the values
 */
function notch(parts: Parts, read: Read): Values {
  const { esc } = parts
  const told: Values = {
    yes: { INS_HNTCH_MODE: 3, INS_HNTCH_REF: 1 }, no: {
      INS_HNTCH_MODE: 1, INS_HNTCH_REF: from(read('MOT_THST_HOVER'), n => n),
    },
  }[esc] ?? {}

  return {
    INS_HNTCH_FREQ: from(read('INS_GYRO_FILTER'), n => 1.4 * n),
    // (a filter of its own for each motor, since ArduPilot 4.6, which named this one anew)
    INS_HNTCH_OPTS: read('GPS1_TYPE') === undefined ? 0 : 2,
    ...told,
  }
}

/**
 * The IMU the EKF uses, as a mask.
 *
 * @param read the vehicle's values
 * @returns the mask
 */
function imuMask(read: Read): number | undefined {
  const primary = read('EK3_PRIMARY')

  return primary === undefined ? undefined : 2 ** primary
}

/**
 * What is logged for the notch filters: a slow processor, or a big propeller, has batches of samples.
 *
 * @param parts the parts
 * @param read the vehicle's values
 * @returns the values
 */
function logging(parts: Parts, read: Read): Values {
  const { prop, mcu } = parts
  const kind = Number(prop) >= 15 ? 'f4' : mcu
  const logged: Values = {
    f4: { INS_LOG_BAT_MASK: imuMask(read), INS_LOG_BAT_OPT: 4, INS_RAW_LOG_OPT: 0 },
    faster: { INS_LOG_BAT_MASK: 0, INS_LOG_BAT_OPT: 0, INS_RAW_LOG_OPT: 9 },
  }[kind] ?? {}

  return { ...logged, MOT_HOVER_LEARN: Number(read('MOT_THST_HOVER')) > 0.125 ? 2 : undefined }
}

/**
 * The throttle control's values, after the first flight (ArduPilot 4.7 has them under other names, ten times smaller).
 *
 * @param _ the parts
 * @param read the vehicle's values
 * @returns the values
 */
function throttle(_: Parts, read: Read): Values {
  const hover = read('MOT_THST_HOVER')

  return {
    PSC_ACCZ_P: from(hover, n => n), PSC_ACCZ_I: from(hover, n => 2 * n),
    PSC_D_ACC_P: from(hover, n => 0.1 * n), PSC_D_ACC_I: from(hover, n => 0.2 * n),
  }
}

/**
 * A QuadPlane's hover throttle controller, from the throttle it hovers at (Methodic Configurator 480161bb).
 *
 * @param _ what the vehicle is made of (not used)
 * @param read the vehicle's values
 * @returns the values: those of 4.7 and those before it, of which the vehicle has one kind
 */
function quadThrottle(_: Parts, read: Read): Values {
  const hover = read('Q_M_THST_HOVER')

  return {
    Q_P_ACCZ_P: from(hover, n => n), Q_P_ACCZ_I: from(hover, n => 2 * n),
    Q_P_D_ACC_P: from(hover, n => 0.1 * n), Q_P_D_ACC_I: from(hover, n => 0.2 * n),
  }
}

/**
 * A plane's speeds.
 *
 * @param parts the parts
 * @returns the values
 */
function planeSpeeds(parts: Parts): Values {
  const { stall, cruise } = parts
  const least = from(stall, n => Math.ceil(1.25 * n))

  return {
    AIRSPEED_MIN: least, AIRSPEED_CRUISE: from(cruise, n => n), SCALING_SPEED: from(cruise, n => n),
    AIRSPEED_MAX: from(cruise, n => Math.round(Math.max(2 * n, 1.5 * (least ?? 0)))),
  }
}

/** Q_M_PWM_TYPE's DShot protocols, whose range is by definition 1000 to 2000. */
const DSHOT = new Set([4, 5, 6, 7])

/**
 * A QuadPlane's lift motors' range, when their ESCs are DShot (Methodic Configurator's step 14).
 *
 * @param _ the parts
 * @param read the vehicle's values
 * @returns the values
 */
const quadMotors = (_: Parts, read: Read): Values => (DSHOT.has(read('Q_M_PWM_TYPE') ?? -1)
  ? { Q_M_PWM_MIN: 1000, Q_M_PWM_MAX: 2000 }
  : {})

/**
 * How fast a plane may pitch: about 1 g at its cruise speed.
 *
 * @param parts the parts
 * @returns the values
 */
function planeTurns(parts: Parts): Values {
  const rate = from(parts.cruise, n => Math.min(100, Math.round(560 / n)))

  return { PTCH2SRV_RMAX_UP: rate, PTCH2SRV_RMAX_DN: rate }
}

/**
 * A rover's frame.
 *
 * @param parts the parts
 * @returns the values
 */
const roverFrame = (parts: Parts): Values => ({ FRAME_CLASS: { car: 1, boat: 2 }[parts.body] })

/**
 * A rover's outputs: steering and throttle, or a motor on each side.
 *
 * @param parts the parts
 * @returns the values
 */
const roverOutputs = (parts: Parts): Values => ({
  normal: { SERVO1_FUNCTION: 26, SERVO3_FUNCTION: 70 }, skid: { SERVO1_FUNCTION: 73, SERVO3_FUNCTION: 74 },
}[parts.steering] ?? {})

/**
 * A rover's turn rate controller, from its feed-forward and its fastest turn.
 *
 * @param _ the parts
 * @param read the vehicle's values
 * @returns the values
 */
function roverSteering(_: Parts, read: Read): Values {
  const share = from(read('ATC_STR_RAT_FF'), n => 0.2 * n)

  return { ATC_STR_RAT_P: share, ATC_STR_RAT_I: share, ATC_STR_RAT_MAX: from(read('ACRO_TURN_RATE'), n => n) }
}

/**
 * A helicopter's blade pitch when landed: 2 degrees below that of no thrust (from -5 to 0).
 *
 * @param _ the parts
 * @param read the vehicle's values
 * @returns the values
 */
function heliCollective(_: Parts, read: Read): Values {
  const none = read('H_COL_ZERO_THRST')

  return { H_COL_LAND_MIN: none === undefined ? undefined : Math.min(0, Math.max(-5, none - 2)) }
}

/**
 * A helicopter's tail motor's battery compensation.
 *
 * @param parts the parts
 * @returns the values
 */
function heliTail(parts: Parts): Values {
  const { cells } = parts

  return { H_DDFP_BAT_V_MAX: from(cells, n => 4.2 * n), H_DDFP_BAT_V_MIN: from(cells, n => 3.3 * n) }
}

/**
 * A helicopter's critical rotor speed: reached about 3 seconds before the end of the run-up.
 *
 * @param _ the parts
 * @param read the vehicle's values
 * @returns the values
 */
function heliRsc(_: Parts, read: Read): Values {
  const runup = read('H_RSC_RUNUP_TIME')

  return { H_RSC_CRITICAL: runup === undefined || runup <= 3 ? undefined : Math.round(100 * (1 - 3 / runup)) }
}

/**
 * A small helicopter's autotune: a rotor under 1.2 m is swept to higher frequencies.
 *
 * @param parts the parts
 * @returns the values
 */
const heliAutotune = (parts: Parts): Values => (Number(parts.rotor) > 0 && Number(parts.rotor) < 1.2
  ? { AUTOTUNE_FRQ_MAX: 100 }
  : {})

/** What works out the values of a step, by the step's rule. */
const RULES: Readonly<Record<string, (parts: Parts, read: Read) => Values>> = {
  battery,
  motors,
  attitude,
  escs,
  notch,
  logging,
  throttle,
  imuLogging: (_, read) => ({ INS_LOG_BAT_MASK: imuMask(read) }),
  yawFilter: (_, read) => ({ ATC_RAT_YAW_FLTD: from(read('INS_GYRO_FILTER'), n => n / 4) }),
  planeSpeeds,
  planeTurns,
  quadMotors,
  quadThrottle,
  roverFrame,
  roverOutputs,
  roverSteering,
  roverNavigation: (_, read) => ({ PSC_VEL_I: from(read('PSC_VEL_P'), n => 0.2 * n) }),
  heliCollective,
  heliTail,
  heliRsc,
  heliAutotune,
}

/** A value proposed. */
export interface Proposal extends StepChange {
  /** The value. */
  value: number
  /** The vehicle's (undefined: it does not have the parameter, or not yet). */
  current: number | undefined
}

/**
 * The values a step proposes.
 *
 * @param step the step
 * @param parts what the vehicle is made of
 * @param read the vehicle's values
 * @returns them, in the step's order
 */
export function proposals(step: Step, parts: Parts, read: Read): Proposal[] {
  const worked = RULES[step.rule]?.(parts, read) ?? {}

  return step.changes.flatMap(change => {
    const value = change.value ?? worked[change.name]

    return value === undefined ? [] : [{ ...change, value, current: read(change.name) }]
  })
}

/**
 * Whether the vehicle already has a value proposed (it keeps numbers in single precision).
 *
 * @param proposal the proposal
 * @returns true when it does
 */
export function isSet(proposal: Proposal): boolean {
  const { value, current } = proposal

  return current !== undefined && Math.abs(current - value) <= Math.abs(value) * 1e-6
}
