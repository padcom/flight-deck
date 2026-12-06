// Numbers as text, in the two ways the app needs them. What a person reads is rounded (`numberText`): the vehicle's floats hold
// about 7 digits, and what comes after is noise. What a file keeps is exact (`showNumber`): it reads back as the same number.

/** The digits of a float that mean something, at the most. */
const READ_DIGITS = 7

/** How far off, as a part of the number, a shorter number may be and still be the same one to a person: noise of a float. */
const NOISE = 5e-7

/** The most digits a float (REAL32) needs to be read back as the same number. */
const FLOAT_DIGITS = 9

/** The digits of a double that are meaningful (it has 15 to 17; the 16th and the 17th are mostly noise). */
const DOUBLE_DIGITS = 15

/**
 * A number without the noise of a float: the shortest one that differs from it only by noise. 0.1 for 0.10000000149 (the float
 * as a double) and for 0.10000001 (a float that was calculated), and 0.1283947 for itself. Whole numbers are as they are.
 *
 * @param n the number
 * @returns the number a person means by it
 */
export function rounded(n: number): number {
  if (Number.isInteger(n)) {
    return n + 0
  }
  for (let digits = 1; digits < READ_DIGITS; digits += 1) {
    const short = Number(n.toPrecision(digits))
    if (Math.abs(short - n) <= Math.abs(n) * NOISE) {
      return short
    }
  }

  return Number(n.toPrecision(READ_DIGITS))
}

/**
 * A number as a person reads it, rounded. Only for showing: what is not edited is never sent or saved as this.
 *
 * @param n the number
 * @param decimals the decimals it is rounded to instead (a latitude's 7, which are more digits than a float has)
 * @returns the text
 */
export function numberText(n: number, decimals?: number): string {
  return String(decimals === undefined ? rounded(n) : Number(n.toFixed(decimals)) + 0)
}

/**
 * The shortest text that is the same float.
 *
 * @param n a number that is a float
 * @returns the text, without the digits of the double that only the widening put there
 */
function shortestFloat(n: number): string {
  for (let digits = 1; digits <= FLOAT_DIGITS; digits += 1) {
    const text = n.toPrecision(digits)
    if (Math.fround(Number(text)) === n) {
      return String(Number(text))
    }
  }

  return String(n)
}

/**
 * A number as a file keeps it: a whole number to the last digit, a float as the shortest text that is the same float (0.1, not
 * 0.10000000149011612), and any other number to the 15 digits a double keeps.
 *
 * @param n the value
 * @returns the text
 */
export function showNumber(n: number): string {
  if (Number.isInteger(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER) {
    return String(n)
  }

  return Math.fround(n) === n ? shortestFloat(n) : String(Number(n.toPrecision(DOUBLE_DIGITS)))
}

/**
 * Whether the rounding hides that two numbers differ (as floats: 0.1 in a file is the vehicle's 0.1).
 *
 * @param a one
 * @param b the other
 * @returns true when they differ and look the same
 */
function hides(a: number, b: number): boolean {
  return Math.fround(a) !== Math.fround(b) && numberText(a) === numberText(b)
}

/**
 * How two numbers are shown side by side: rounded, or exact where they differ only by what the rounding hides (a change is never
 * shown as "0.3 → 0.3").
 *
 * @param a one (none: null or undefined)
 * @param b the other
 * @returns what makes the text of each
 */
export function textsOf(a: number | null | undefined, b: number | null | undefined): (n: number) => string {
  return typeof a === 'number' && typeof b === 'number' && hides(a, b) ? showNumber : n => numberText(n)
}
