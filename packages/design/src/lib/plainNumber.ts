// A typed number with a decimal comma as a number with a decimal point (from Drone Configurator's paramValue.ts).

/** One comma, and not exactly three digits after it ("1,500" may be a thousand five hundred: it is not guessed at). */
const DECIMAL_COMMA = /^[+-]?\d*,(?!\d{3}$)\d*$/u

/**
 * A typed number with a decimal comma ("0,5") as a number with the decimal point. Only one comma, with no point in the text
 * and not exactly three digits after the comma, is taken for a decimal comma; anything else is left as it is ("1,2,3" and
 * "1,500.5" are not numbers, and "1,500" is not guessed to be 1.5: it is not a number either, rather than a wrong one).
 *
 * @param text what was typed
 * @returns the text, trimmed, with the comma made a point when it was a decimal comma
 */
export function plainNumber(text: string): string {
  const trimmed = text.trim()

  return DECIMAL_COMMA.test(trimmed) ? trimmed.replace(',', '.') : trimmed
}
