// Numbers as the instruments show them: English (Flight Deck has one language), a fixed number of decimals, no grouping
// surprises, and never "-0.0". A small stand-in for Drone Configurator's `useFormat().number`; the formatters are made once per
// number of decimals.

/** The formatters made so far, by number of decimals. */
const formats = new Map<number, Intl.NumberFormat>()

/**
 * The formatter for a number of decimals.
 *
 * @param digits how many decimals to show
 * @returns the formatter, made on first use
 */
function formatOf(digits: number): Intl.NumberFormat {
  const known = formats.get(digits)
  if (known) {
    return known
  }
  // 'negative': a value that rounds to zero is "0.0", never "-0.0" (angles that round to zero can give -0).
  const made = new Intl.NumberFormat('en', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    signDisplay: 'negative',
  })
  formats.set(digits, made)

  return made
}

/**
 * A number with exactly `digits` decimals.
 *
 * @param value the number
 * @param digits how many decimals (none when not given)
 * @returns the text
 */
export function formatNumber(value: number, digits = 0): string {
  return formatOf(digits).format(value)
}
