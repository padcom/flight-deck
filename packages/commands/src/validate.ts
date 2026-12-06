// Checking arguments against a command's schema: the dialog checks them, and `invoke` checks them again (a command never
// trusts its caller).
import type { ArgSpec, Args, ArgsSchema } from './command'

/**
 * Whether a number is out of its argument's range.
 *
 * @param spec the argument
 * @param spec.min the smallest value allowed
 * @param spec.max the greatest value allowed
 * @param value the number
 * @returns the problem, or null
 */
function rangeProblem(spec: { min?: number, max?: number }, value: number): string | null {
  const { min = -Infinity, max = Infinity } = spec

  return Math.min(Math.max(value, min), max) === value ? null : 'out of range'
}

/** The checks of each argument type: what is wrong with a value, or null. */
const CHECKS: { [K in ArgSpec['type']]: (spec: Extract<ArgSpec, { type: K }>, value: unknown) => string | null } = {
  number: (spec, value) => {
    if (!Number.isFinite(value)) {
      return 'not a number'
    }

    return spec.integer === true && !Number.isInteger(value) ? 'not a whole number' : rangeProblem(spec, value as number)
  },
  string: (spec, value) => {
    if (typeof value !== 'string') {
      return 'not text'
    }

    return spec.pattern === undefined || new RegExp(spec.pattern, 'u').test(value) ? null : 'not in the expected form'
  },
  boolean: (_spec, value) => (typeof value === 'boolean' ? null : 'not yes or no'),
  enum: (spec, value) => (spec.options.some(option => option.value === value) ? null : 'not one of the choices'),
}

/**
 * What is wrong with one argument.
 *
 * @param spec the argument's spec
 * @param value its value
 * @returns the problem, or null
 */
function problemOf(spec: ArgSpec, value: unknown): string | null {
  if (value === undefined) {
    return spec.optional === true ? null : 'missing'
  }
  const check = CHECKS[spec.type] as (spec: ArgSpec, value: unknown) => string | null

  return check(spec, value)
}

/**
 * What is wrong with a command's arguments: every missing, mistyped or out-of-range value, and every unknown name.
 *
 * @param schema the command's schema (none: it takes no arguments)
 * @param args the arguments
 * @returns the problems, `name: what`; empty when they're right
 */
export function validateArgs(schema: ArgsSchema | undefined, args: Args): string[] {
  const specs = schema ?? {}
  const known = Object.entries(specs).flatMap(([name, spec]) => {
    const problem = problemOf(spec, args[name])

    return problem === null ? [] : [`${name}: ${problem}`]
  })
  const unknown = Object.keys(args).filter(name => !(name in specs)).map(name => `${name}: not an argument of this command`)

  return [...known, ...unknown]
}
