// The form of an asking command's dialog (docs/ELECTRON-UI.md, "a pair"), without its markup: the fields made from the command's
// argument schema, prefilled, read back into arguments, and what is wrong with them as messages of the interface. The checks
// are the registry's own (`validateArgs`), so the dialog and `invoke` never disagree.
import { type ArgSpec, type Args, type ArgsSchema, validateArgs } from '@flight-deck/commands'
import { numberText } from '@flight-deck/numbers'

/** What a field holds while it is edited: the text of a number or a string, the tick of a boolean, an enum option's index. */
export type FieldValue = string | boolean

/** The fields of a form by argument name. */
export type FieldValues = Record<string, FieldValue>

/** What is wrong with a field: a message of the interface and its parameters. */
export interface FieldProblem {
  /** The message. */
  key: string
  /** Its parameters. */
  params: Record<string, unknown>
}

/**
 * The index of the option an enum argument has, as the field holds it.
 *
 * @param spec the argument
 * @param value its value, if it has one
 * @returns the index as text, or '' for none
 */
function optionIndex(spec: Extract<ArgSpec, { type: 'enum' }>, value: unknown): string {
  const at = spec.options.findIndex(option => option.value === value)
  if (at >= 0) {
    return String(at)
  }

  return spec.optional === true || spec.options.length === 0 ? '' : '0'
}

/** How each type of argument is shown in its field, from a value that may be missing. */
const SHOWN: { [K in ArgSpec['type']]: (spec: Extract<ArgSpec, { type: K }>, value: unknown) => FieldValue } = {
  number: (_spec, value) => (typeof value === 'number' ? numberText(value) : ''),
  string: (_spec, value) => (typeof value === 'string' ? value : ''),
  boolean: (_spec, value) => value === true,
  enum: optionIndex,
}

/**
 * The fields of a form, prefilled.
 *
 * @param schema the command's arguments
 * @param prefill the values to start from (the ones used last time, or the app's defaults)
 * @returns the fields
 */
export function initialFields(schema: ArgsSchema, prefill: Args): FieldValues {
  return Object.fromEntries(Object.entries(schema).map(([name, spec]) => {
    const show = SHOWN[spec.type] as (spec: ArgSpec, value: unknown) => FieldValue

    return [name, show(spec, prefill[name])]
  }))
}

/**
 * A number field's value: the number typed, NaN for text that isn't one.
 *
 * @param text what was typed
 * @returns the number
 */
function numberOf(text: string): number {
  return Number(text.trim().replace(',', '.'))
}

/** How each type of argument is read from its field (undefined: the field is empty). */
const READ: { [K in ArgSpec['type']]: (spec: Extract<ArgSpec, { type: K }>, field: FieldValue) => Args[string] | undefined } = {
  number: (_spec, field) => (String(field).trim() === '' ? undefined : numberOf(String(field))),
  string: (_spec, field) => (field === '' ? undefined : String(field)),
  boolean: (_spec, field) => field === true,
  enum: (spec, field) => (field === '' ? undefined : spec.options[Number(field)]?.value),
}

/**
 * The arguments the fields hold: an empty field is a missing argument.
 *
 * @param schema the command's arguments
 * @param fields the fields
 * @returns the arguments
 */
export function argsOf(schema: ArgsSchema, fields: FieldValues): Args {
  return Object.fromEntries(Object.entries(schema).flatMap(([name, spec]) => {
    const read = READ[spec.type] as (spec: ArgSpec, field: FieldValue) => Args[string] | undefined
    const value = read(spec, fields[name] ?? '')

    return value === undefined ? [] : [[name, value]]
  }))
}

/**
 * The arguments that are asked for, as the others are.
 *
 * @param schema the command's arguments
 * @param fields the fields
 * @returns the arguments
 */
export function askedFor(schema: ArgsSchema, fields: FieldValues): ArgsSchema {
  const args = argsOf(schema, fields)

  return Object.fromEntries(Object.entries(schema).filter(([, { when }]) => (
    when === undefined || when.is.some(value => value === args[when.arg])
  )))
}

/**
 * The message of a number out of its range: between both ends, or beyond the one it has.
 *
 * @param spec the argument
 * @returns the problem
 */
function rangeProblem(spec: ArgSpec): FieldProblem {
  const { min, max } = spec as { min?: number, max?: number }
  if (min !== undefined && max !== undefined) {
    return { key: 'commands.args.range', params: { min, max } }
  }

  return min === undefined ? { key: 'commands.args.atMost', params: { max } } : { key: 'commands.args.atLeast', params: { min } }
}

/** The message of each problem `validateArgs` finds. */
const MESSAGES: Record<string, string> = {
  'missing': 'commands.args.missing',
  'not a number': 'commands.args.notNumber',
  'not a whole number': 'commands.args.notWhole',
  'not in the expected form': 'commands.args.pattern',
}

/**
 * The message of a problem with an argument.
 *
 * @param spec the argument
 * @param problem what `validateArgs` says
 * @returns the message
 */
function problemOf(spec: ArgSpec, problem: string): FieldProblem {
  if (problem === 'out of range') {
    return rangeProblem(spec)
  }

  return { key: MESSAGES[problem] ?? 'commands.args.invalid', params: {} }
}

/**
 * What is wrong with the arguments, field by field (the registry's checks).
 *
 * @param schema the command's arguments
 * @param args the arguments the fields hold
 * @returns the problems by argument name; empty when the arguments are right
 */
export function fieldProblems(schema: ArgsSchema, args: Args): Record<string, FieldProblem> {
  return Object.fromEntries(validateArgs(schema, args).flatMap(line => {
    const [name = '', problem = ''] = line.split(': ', 2)
    const spec = schema[name]

    return spec === undefined ? [] : [[name, problemOf(spec, problem)]]
  }))
}
