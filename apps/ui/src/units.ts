// The units the values are shown in: the vehicle's are metres and metres a second, and so are everything that is sent to it.

/** A unit of length. */
export type LengthUnit = 'm' | 'ft'

/** A unit of speed. */
export type SpeedUnit = 'm/s' | 'km/h' | 'mph' | 'kn'

/** The units chosen. */
export interface Units {
  /** The unit of heights and distances. */
  length: LengthUnit
  /** The unit of speeds. */
  speed: SpeedUnit
}

/** How many of each unit of length a metre is. */
export const LENGTHS: Readonly<Record<LengthUnit, number>> = { m: 1, ft: 1 / 0.3048 }

/** How many of each unit of speed a metre a second is. */
export const SPEEDS: Readonly<Record<SpeedUnit, number>> = { 'm/s': 1, 'km/h': 3.6, 'mph': 3600 / 1609.344, 'kn': 3600 / 1852 }

/** The vehicle's units. */
export const METRIC: Units = { length: 'm', speed: 'm/s' }

/**
 * A length in the unit chosen.
 *
 * @param metres the length
 * @param units the units
 * @returns the length (undefined stays so)
 */
export function inLength<T extends number | undefined>(metres: T, units: Units): T {
  return (metres === undefined ? undefined : metres * LENGTHS[units.length]) as T
}

/**
 * A speed in the unit chosen.
 *
 * @param speed metres a second
 * @param units the units
 * @returns the speed (undefined stays so)
 */
export function inSpeed<T extends number | undefined>(speed: T, units: Units): T {
  return (speed === undefined ? undefined : speed * SPEEDS[units.speed]) as T
}

/** How a label ends that says a unit which can be changed. */
const UNIT = /\((?<unit>m|m\/s)\)$/u

/** What is chosen for each of the vehicle's units. */
const CHOICES: Readonly<Record<string, (units: Units) => { name: string, factor: number }>> = {
  'm': ({ length }) => ({ name: length, factor: LENGTHS[length] }),
  'm/s': ({ speed }) => ({ name: speed, factor: SPEEDS[speed] }),
}

/**
 * The factor and the label of a value in the units chosen, by the unit its label says.
 *
 * @param label the label, with the vehicle's unit in brackets at its end
 * @param units the units
 * @returns the label with the unit chosen, and what the value is multiplied by
 */
export function labelled(label: string, units: Units): { label: string, factor: number } {
  const { unit } = { unit: '', ...UNIT.exec(label)?.groups }
  const choice = CHOICES[unit]?.(units)

  return choice === undefined ? { label, factor: 1 } : { label: label.replace(UNIT, `(${choice.name})`), factor: choice.factor }
}
