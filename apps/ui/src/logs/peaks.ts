// Where a spectrum is strongest.

/**
 * The frequencies at which a spectrum is stronger than beside them, the strongest first.
 *
 * @param hz the frequencies
 * @param values how strong each is
 * @param count how many at most
 * @returns the frequencies
 */
export function peaksOf(hz: Float64Array, values: Float64Array, count: number): number[] {
  return [...values.keys()].slice(1, -1).filter(i => values[i]! > values[i - 1]! && values[i]! >= values[i + 1]!)
    .sort((a, b) => values[b]! - values[a]!).slice(0, count).map(i => hz[i]!)
}

/** How many decibels under the strongest are drawn. */
const RANGE = 80

/**
 * A spectrum as a line in a box of 1000 by 100.
 *
 * @param hz the frequencies
 * @param values how strong each is
 * @param decibels whether it is of decibels
 * @returns the line's points
 */
export function curveOf(hz: Float64Array, values: Float64Array, decibels: boolean): string {
  const [most, tall] = [hz.at(-1)!, values.reduce((high, value) => Math.max(high, value), 1e-9)]
  const high = (value: number): number => (
    decibels ? Math.max(0, 1 + 20 * Math.log10(Math.max(1e-12, value / tall)) / RANGE) : value / tall)

  return [...hz].map((at, i) => `${(at / most * 1000).toFixed(1)},${(98 - high(values[i]!) * 95).toFixed(1)}`).join(' ')
}
