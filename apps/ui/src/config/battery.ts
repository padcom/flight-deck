// A battery monitor's calibration: the scales of its volts and amps, from what is measured on the battery or from the power
// module. From Mission Planner's ConfigBatteryMonitoring. Pure.

/** What a monitor multiplies what it measures by. */
export interface BatteryScale {
  /** Volts (BATTn_VOLT_MULT). */
  volts: number
  /** Amps (BATTn_AMP_PERVLT). */
  amps: number
}

// The power modules Mission Planner knows.
export const POWER_MODULES: Readonly<Record<string, BatteryScale>> = {
  'AttoPilot 45 A': { volts: 4.127115, amps: 13.6612 },
  'AttoPilot 90 A': { volts: 15.70105, amps: 27.3224 },
  'AttoPilot 180 A': { volts: 15.70105, amps: 54.64481 },
  '3DR Power Module': { volts: 10.10101, amps: 18.0018 },
  '3DR 4 in 1 ESC': { volts: 12.02, amps: 17 },
  '3DR HV Power Module': { volts: 12.02, amps: 24 },
  'Cube HV Power Module': { volts: 12.02, amps: 39.877 },
  'CUAV HV PM': { volts: 18, amps: 24 },
  'Holybro Power Module': { volts: 18.182, amps: 36.364 },
}

/** The pins a battery is measured on. */
export interface BatteryPins {
  /** Volts (BATTn_VOLT_PIN). */
  volts: number
  /** Amps (BATTn_CURR_PIN). */
  amps: number
}

// The boards Mission Planner knows that ArduPilot still has.
export const BOARDS: Readonly<Record<string, BatteryPins>> = {
  'CubeOrange': { volts: 14, amps: 15 }, 'Cube or Pixhawk': { volts: 2, amps: 3 }, 'CUAV V5 or Pixhawk 4': { volts: 0, amps: 1 },
  'Durandal or Zealot H743': { volts: 16, amps: 17 }, 'Pixhawk 6C or Pix32 v6': { volts: 8, amps: 4 },
  'Zealot F427': { volts: 13, amps: 12 }, 'PX4': { volts: 100, amps: 101 }, 'VR Brain 5': { volts: 10, amps: 11 },
}

/**
 * The names of the parameters of a battery's pins.
 *
 * @param battery the battery, from 1
 * @returns the names
 */
export function pinNames(battery: number): Record<keyof BatteryPins, string> {
  const prefix = battery === 1 ? 'BATT' : `BATT${battery}`

  return { volts: `${prefix}_VOLT_PIN`, amps: `${prefix}_CURR_PIN` }
}

/**
 * The names of the parameters of a battery's scales.
 *
 * @param battery the battery, from 1
 * @returns the names
 */
export function scaleNames(battery: number): Record<keyof BatteryScale, string> {
  const prefix = battery === 1 ? 'BATT' : `BATT${battery}`

  return { volts: `${prefix}_VOLT_MULT`, amps: `${prefix}_AMP_PERVLT` }
}

/**
 * A scale that makes the vehicle say what is measured.
 *
 * @param scale the scale it has
 * @param said what it says
 * @param measured what is measured
 * @returns the scale, or null when none can be worked out
 */
export function rescaled(scale: number, said: number, measured: number): number | null {
  const next = scale * measured / said

  return Number.isFinite(next) && next > 0 ? next : null
}

/**
 * The name of what has a battery's two values.
 *
 * @param known the things that are known
 * @param values the values
 * @returns its name; '' for none
 */
export function nameOfScale(
  known: Readonly<Record<string, BatteryScale>>, values: Readonly<Record<keyof BatteryScale, number | null>>,
): string {
  // (the vehicle holds the values as 32-bit numbers)
  const same = (a: number, b: number | null): boolean => b !== null && Math.abs(a - b) < 1e-4

  return Object.entries(known).find(([, own]) => same(own.volts, values.volts) && same(own.amps, values.amps))?.[0] ?? ''
}
