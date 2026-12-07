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
