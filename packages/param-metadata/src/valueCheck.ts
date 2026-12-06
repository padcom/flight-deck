// Whether a value is one a parameter can take, from its type alone, from Drone Configurator's lib/params/draft.ts (MIT). The
// reasons are codes with their details (`TypeProblem`), which the interface puts in words (ui-forms has the English).
import { plainNumber } from './paramValue'
import type { ValueType } from './paramValue'

/** Why a parameter cannot take a value. */
export type TypeProblem
  = | { code: 'number' }
    | { code: 'ambiguous', text: string }
    | { code: 'range', type: string, min: number, max: number }
    | { code: 'notExact', value: number }
    | { code: 'tooLarge' }

/** A comma with exactly three digits after it: a decimal comma or a thousands group (see `plainNumber`). */
const AMBIGUOUS = /^[+-]?\d*,\d{3}$/u

/** The range of each integer type of the vehicle's parameters. */
const RANGES: Record<string, [number, number]> = {
  UINT8: [0, 255],
  INT8: [-128, 127],
  UINT16: [0, 65535],
  INT16: [-32768, 32767],
  UINT32: [0, 4294967295],
  INT32: [-2147483648, 2147483647],
}

/**
 * Whether a value is outside a range.
 *
 * @param range the lowest and the highest value
 * @param n the value
 * @returns true if it is below or above the range
 */
const outside = (range: [number, number], n: number) => n < range[0] || n > range[1]

/**
 * Why a whole-number parameter cannot take a value. A number with decimals is not a problem: it is taken as the nearest whole
 * number, and it is that number that has to be in the range.
 *
 * @param param the parameter's kind and type
 * @param n the value
 * @returns the problem, or null
 */
function integerProblem(param: ValueType, n: number): TypeProblem | null {
  const range = RANGES[param.type]
  const whole = Math.round(n)
  if (range && outside(range, whole)) {
    return { code: 'range', type: param.type, min: range[0], max: range[1] }
  }

  // ArduPilot takes a value over MAVLink as a 32-bit float: an integer above 2^24 is exact only where a float is.
  return Math.fround(whole) === whole ? null : { code: 'notExact', value: whole }
}

/**
 * Why a parameter cannot take a number, given its type.
 *
 * @param param the parameter's kind and type
 * @param n the value
 * @returns the problem, or null
 */
export function typeProblem(param: ValueType, n: number): TypeProblem | null {
  if (param.kind === 'int') {
    return integerProblem(param, n)
  }

  return param.type === 'REAL32' && !Number.isFinite(Math.fround(n)) ? { code: 'tooLarge' } : null
}

/**
 * Why a text is not a value a parameter can take, or null if it is.
 *
 * @param param the parameter's kind and type
 * @param text what was typed (or read from a file)
 * @returns the problem, or null
 */
export function textProblem(param: ValueType, text: string): TypeProblem | null {
  const trimmed = plainNumber(text)
  if (trimmed === '' || !Number.isFinite(Number(trimmed))) {
    // "1,500" and "0,500" may be a decimal or a thousands group: they are not guessed at, and the problem says why.
    return AMBIGUOUS.test(text.trim()) ? { code: 'ambiguous', text: text.trim() } : { code: 'number' }
  }

  return typeProblem(param, Number(trimmed))
}
