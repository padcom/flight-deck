// The round gauges: what each shows, and where its needle points. Pure.

/** A gauge. */
export interface Gauge {
  /** Its name: a value of the Quick view. */
  id: string
  /** The value at the start of its scale. */
  min: number
  /** The value at the end. */
  max: number
  /** Whether it goes all the way round (a compass). */
  round: boolean
  /** What its scale counts in. */
  step: number
}

/** The gauges, Mission Planner's. */
export const GAUGES: readonly Gauge[] = [
  { id: 'climb', min: -10, max: 10, round: false, step: 5 },
  { id: 'groundspeed', min: 0, max: 30, round: false, step: 5 },
  { id: 'altitude', min: 0, max: 100, round: false, step: 20 },
  { id: 'heading', min: 0, max: 360, round: true, step: 45 },
]

/** Where a scale that does not go all the way round begins, and how far it goes (degrees clockwise from the top). */
const START = -135

const SWEEP = 270

/**
 * A gauge whose scale holds a value: as it is, or longer (doubled until it does).
 *
 * @param gauge the gauge
 * @param value the value
 * @returns the gauge
 */
export function stretched(gauge: Gauge, value: number): Gauge {
  if (gauge.round || Math.abs(value) <= gauge.max) {
    return gauge
  }

  return stretched({ ...gauge, min: gauge.min * 2, max: gauge.max * 2, step: gauge.step * 2 }, value)
}

/**
 * Where the needle points.
 *
 * @param gauge the gauge
 * @param value the value
 * @returns degrees clockwise from the top
 */
export function needle(gauge: Gauge, value: number): number {
  const part = (value - gauge.min) / (gauge.max - gauge.min)

  return gauge.round ? part * 360 : START + Math.min(1, Math.max(0, part)) * SWEEP
}

/**
 * The marks of a gauge's scale.
 *
 * @param gauge the gauge
 * @returns each mark's value and where it is (degrees)
 */
export function marks(gauge: Gauge): { value: number, angle: number }[] {
  const count = Math.round((gauge.max - gauge.min) / gauge.step) + Number(!gauge.round)

  return Array.from({ length: count }, (_, i) => gauge.min + i * gauge.step)
    .map(value => ({ value, angle: needle(gauge, value) }))
}
