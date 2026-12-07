// The lines of the coordinates over a map: which latitudes and longitudes have one.

/** The distances between lines (degrees). */
const STEPS = [30, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01, 0.005, 0.002, 0.001, 0.0005, 0.0002, 0.0001, 0.00005]

/** The most lines each way. */
const MOST = 8

/**
 * The lines between two values.
 *
 * @param low the lower
 * @param high the higher
 * @param step how far apart the lines are
 * @returns where they are, as text with no more places than it needs
 */
export function linesBetween(low: number, high: number, step: number): string[] {
  const places = Math.max(0, Math.ceil(-Math.log10(step) - 1e-9))

  return Array.from({ length: Math.max(0, Math.floor(high / step) - Math.ceil(low / step) + 1) }, (_, i) => (
    ((Math.ceil(low / step) + i) * step).toFixed(places)
  ))
}

/**
 * How far apart the lines of a map are.
 *
 * @param span how much of the earth the map shows (degrees)
 * @returns the distance (degrees)
 */
export function stepFor(span: number): number {
  return STEPS.findLast(step => span / step <= MOST) ?? STEPS[0]!
}
