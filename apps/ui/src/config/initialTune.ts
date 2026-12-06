// The parameters a new copter starts its tuning from, worked out from its propellers and battery: Mission Planner's Initial Tune
// Parameters (GCSViews/ConfigurationView/ConfigInitialParams.cs). Pure.

/** What they are worked out from. */
export interface TuneInput {
  /** The propellers' diameter (inches). */
  prop: number
  /** The battery's cells. */
  cells: number
  /** A cell's volts when full. */
  full: number
  /** A cell's volts when empty. */
  empty: number
  /** T-Motor Flame ESCs. */
  flame: boolean
  /** The battery failsafe and the fence as well. */
  safety: boolean
}

/** A battery's chemistry: its cell's volts. */
export const CHEMISTRIES = {
  lipo: { full: 4.2, empty: 3.3 },
  lipoHv: { full: 4.35, empty: 3.3 },
  liIon: { full: 4.1, empty: 2.8 },
} as const

/** A battery's chemistry. */
export type Chemistry = keyof typeof CHEMISTRIES

/** Parameters by name. */
type Values = Record<string, number>

/**
 * A number rounded to a place.
 *
 * @param value the number
 * @param place the place (100, 0.01)
 * @returns the number
 */
function roundTo(value: number, place: number): number {
  return Number((Math.round(value / place) * place).toFixed(2))
}

/**
 * The attitude controller's parameters, with the accelerations in the unit the vehicle has them in.
 *
 * @param prop the propellers (inches)
 * @param prefix `ATC`, or a VTOL plane's `Q_A`
 * @param has whether the vehicle has a parameter
 * @returns the parameters
 */
function attitude(prop: number, prefix: string, has: (name: string) => boolean): Values {
  const yaw = Math.max(8000, roundTo(-900 * prop + 36000, 100))
  const tilt = Math.max(10000, roundTo(-2.613267 * prop ** 3 + 343.39216 * prop ** 2 - 15083.7121 * prop + 235771, 100))
  const filter = Math.max(20, Math.round(289.22 * prop ** -0.838))
  const half = Math.max(10, filter / 2)
  // ArduPilot 4.7 has them in degrees, under another name.
  const [accel, unit] = has(`${prefix}_ACCEL_P_MAX`) ? ['ACCEL', 1] : ['ACC', 100]

  return {
    ACRO_YAW_P: roundTo(0.5 * yaw / 4500, 0.01),
    [`${prefix}_${accel}_P_MAX`]: tilt / unit, [`${prefix}_${accel}_R_MAX`]: tilt / unit,
    [`${prefix}_${accel}_Y_MAX`]: yaw / unit,
    [`${prefix}_RAT_PIT_FLTD`]: half, [`${prefix}_RAT_PIT_FLTE`]: 0, [`${prefix}_RAT_PIT_FLTT`]: half,
    [`${prefix}_RAT_RLL_FLTD`]: half, [`${prefix}_RAT_RLL_FLTE`]: 0, [`${prefix}_RAT_RLL_FLTT`]: half,
    [`${prefix}_RAT_YAW_FLTD`]: 0, [`${prefix}_RAT_YAW_FLTE`]: 2, [`${prefix}_RAT_YAW_FLTT`]: half,
    [`${prefix}_THR_MIX_MAN`]: 0.1, INS_ACCEL_FILTER: 10, INS_GYRO_FILTER: filter,
  }
}

/**
 * The motors' and the battery's parameters.
 *
 * @param input what they are worked out from
 * @param prefix `MOT`, or a VTOL plane's `Q_M`
 * @returns the parameters
 */
function power(input: TuneInput, prefix: string): Values {
  const { prop, cells, full, empty, flame } = input
  const expo = flame ? 0.2 : Math.min(roundTo(0.15686 * Math.log(prop) + 0.23693, 0.01), 0.8)
  const volts = (value: number): number => roundTo(value, 0.01)

  return {
    [`${prefix}_THST_EXPO`]: expo, [`${prefix}_THST_HOVER`]: 0.2,
    BATT_ARM_VOLT: volts((cells - 1) * 0.1 + (empty + 0.3) * cells),
    BATT_CRT_VOLT: volts((empty + 0.2) * cells),
    BATT_LOW_VOLT: volts((empty + 0.3) * cells),
    [`${prefix}_BAT_VOLT_MAX`]: volts(full * cells), [`${prefix}_BAT_VOLT_MIN`]: volts(empty * cells),
    ...(flame ? { [`${prefix}_PWM_MIN`]: 1100, [`${prefix}_PWM_MAX`]: 1940 } : {}),
  }
}

/** The battery failsafe (return, then land) and the fence. */
const SAFETY: Values = {
  BATT_FS_CRT_ACT: 1, BATT_FS_LOW_ACT: 2, FENCE_ACTION: 3, FENCE_ALT_MAX: 120, FENCE_ENABLE: 1, FENCE_RADIUS: 150, FENCE_TYPE: 7,
}

/**
 * The parameters to start from, of those the vehicle has.
 *
 * @param input what they are worked out from
 * @param has whether the vehicle has a parameter
 * @returns the parameters by name
 */
export function initialTune(input: TuneInput, has: (name: string) => boolean): Map<string, number> {
  const vtol = has('Q_FRAME_CLASS')
  const [atc, mot] = vtol ? ['Q_A', 'Q_M'] as const : ['ATC', 'MOT'] as const
  const safety = input.safety && !vtol ? SAFETY : {}
  const all = { ...attitude(input.prop, atc, has), ...power(input, mot), ...safety }

  return new Map(Object.entries(all).filter(([name]) => has(name)))
}
