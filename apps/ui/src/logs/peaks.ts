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
