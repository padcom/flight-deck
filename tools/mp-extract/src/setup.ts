// Hints from the code-behind (X.cs): the `<control>.setup(...)` calls on Mission Planner's Mavlink* controls, which
// bind a control to its parameter(s). From each call: the arguments as written, the parameter names (upper-case
// string literals), and the numbers the control's setup signature gives meaning to, when they are literals.
import { closing, depthChange } from './statements.ts'
import { Parser } from './syntax.ts'
import { type Token, tokenize } from './tokens.ts'
import { evaluate } from './values.ts'

/** A numeric range, as far as the literals say. */
export interface Range {
  /** The lowest value. */
  min?: number
  /** The highest value. */
  max?: number
  /** The step. */
  increment?: number
  /** The display scale (the parameter's value times it is shown). */
  scale?: number
}

/** A check box's values. */
export interface CheckValues {
  /** The parameter's value when checked. */
  readonly on: number
  /** The parameter's value when not. */
  readonly off: number
}

/** One `setup(...)` call. */
export interface SetupCall {
  /** The control it is called on. */
  readonly control: string
  /** Its 1-based line in the code-behind. */
  readonly line: number
  /** The arguments, as written (whitespace collapsed). */
  readonly args: readonly string[]
  /** The parameter names among the string literals of the arguments, in order, without repeats. */
  readonly params: readonly string[]
  /** The range, from literal arguments, for the controls whose signature has one. */
  readonly range?: Range
  /** A check box's on and off values, when literal. */
  readonly values?: CheckValues
}

/** The `setup` calls of a code-behind file. */
export interface SetupCalls {
  /** The calls on designer controls. */
  readonly calls: SetupCall[]
  /** The receivers of calls that aren't designer controls (locals, controls made in code). */
  readonly unknown: { name: string, line: number }[]
}

/** Where the numbers are in a control's `setup` arguments. */
interface Signature {
  readonly range?: Readonly<Record<keyof Range, number>>
  readonly values?: Readonly<Record<keyof CheckValues, number>>
}

/** The setup signatures by control type (MissionPlanner.Controls, ExtLibs/Controls/RangeControl). */
const SIGNATURES = new Map<string, Signature>([
  // setup(float Min, float Max, float Scale, float Increment, string paramname | string[] paramname, ...)
  ['MavlinkNumericUpDown', { range: { min: 0, max: 1, increment: 3, scale: 2 } }],
  // setup(double OnValue, double OffValue, string paramname | string[] paramname, ...)
  ['MavlinkCheckBox', { values: { on: 0, off: 1 } }],
  // setup(string param, string Desc, string Label, float increment, float Displayscale, float minrange, float maxrange, ...)
  ['RangeControl', { range: { min: 5, max: 6, increment: 3, scale: 4 } }],
])

const PARAMETER = /^[A-Z][\dA-Z_]*$/u

/**
 * Tells whether a token separates arguments: a comma outside brackets.
 *
 * @param token the token
 * @param depth the bracket depth after it
 * @returns true when it does
 */
function isSeparator(token: Token, depth: number): boolean {
  return depth === 0 && token.kind === 'punct' && token.text === ','
}

/**
 * Splits the tokens between a call's parentheses into its arguments, at the commas outside brackets.
 *
 * @param tokens the tokens
 * @param open the index of the `(`
 * @returns each argument's tokens
 */
function splitArguments(tokens: readonly Token[], open: number): Token[][] {
  const args: Token[][] = [[]]
  let depth = 0
  for (const token of tokens.slice(open + 1, closing(tokens, open))) {
    depth += depthChange(token)

    if (isSeparator(token, depth)) {
      args.push([])
    } else {
      args.at(-1)?.push(token)
    }
  }

  return args.filter(arg => arg.length > 0)
}

/**
 * The value of an argument when it is a numeric literal (possibly negative or cast).
 *
 * @param tokens the argument's tokens
 * @returns the number, or undefined
 */
function numericArgument(tokens: readonly Token[]): number | undefined {
  try {
    const parser = new Parser(tokens, 0)
    const value = evaluate(parser.expression(), () => undefined)

    return parser.pos === tokens.length && typeof value === 'number' ? value : undefined
  } catch {
    return undefined
  }
}

/**
 * Picks numbers out of the arguments by position.
 *
 * @param positions where each number is
 * @param numbers the arguments' numbers (undefined where not a literal)
 * @returns the numbers found, by name
 */
function pick(positions: Readonly<Record<string, number>>, numbers: readonly (number | undefined)[]): Record<string, number> {
  return Object.fromEntries(Object.entries(positions)
    .map(([key, position]) => [key, numbers[position]] as const)
    .filter((entry): entry is readonly [string, number] => entry[1] !== undefined))
}

/**
 * The range a call's literals give.
 *
 * @param signature the control's setup signature
 * @param numbers the arguments' numbers
 * @returns the range, or undefined when there is none
 */
function rangeOf(signature: Signature, numbers: readonly (number | undefined)[]): Range | undefined {
  const range = pick(signature.range ?? {}, numbers)

  return Object.keys(range).length === 0 ? undefined : range
}

/**
 * The check box values a call's literals give.
 *
 * @param signature the control's setup signature
 * @param numbers the arguments' numbers
 * @returns the values, or undefined unless both are literals
 */
function valuesOf(signature: Signature, numbers: readonly (number | undefined)[]): CheckValues | undefined {
  const values = pick(signature.values ?? {}, numbers)

  return Object.keys(values).length === 2 ? values as unknown as CheckValues : undefined
}

/**
 * The parameter names among the string literals of a call's arguments.
 *
 * @param args the arguments' tokens
 * @returns the names, in order, without repeats
 */
function parameterNames(args: readonly Token[][]): string[] {
  const strings = args.flat().filter(token => token.kind === 'string').map(token => String(token.value))

  return [...new Set(strings.filter(text => PARAMETER.test(text)))]
}

/**
 * An argument as written, whitespace collapsed.
 *
 * @param source the code-behind's text
 * @param arg the argument's tokens
 * @returns the text
 */
function argumentText(source: string, arg: readonly Token[]): string {
  return source.slice(arg[0]?.start, arg.at(-1)?.end).replaceAll(/\s+/gu, ' ')
}

/**
 * Describes one `setup(...)` call.
 *
 * @param source the code-behind's text
 * @param control the control's name and short type
 * @param args the arguments' tokens
 * @param line the call's line
 * @returns the call
 */
function setupCall(source: string, control: readonly [string, string], args: readonly Token[][], line: number): SetupCall {
  const signature = SIGNATURES.get(control[1]) ?? {}
  const numbers = args.map(numericArgument)
  const range = rangeOf(signature, numbers)
  const values = valuesOf(signature, numbers)

  return {
    control: control[0],
    line,
    args: args.map(arg => argumentText(source, arg)),
    params: parameterNames(args),
    ...range === undefined ? {} : { range },
    ...values === undefined ? {} : { values },
  }
}

/**
 * The text of the token at an index.
 *
 * @param tokens the tokens
 * @param at the index
 * @returns its text, empty outside the tokens
 */
function textAt(tokens: readonly Token[], at: number): string {
  return tokens[at]?.text ?? ''
}

/**
 * The identifier at an index.
 *
 * @param tokens the tokens
 * @param at the index
 * @returns its text, or null when the token there isn't an identifier
 */
function identifierAt(tokens: readonly Token[], at: number): string | null {
  const token = tokens[at]

  return token?.kind === 'ident' ? token.text : null
}

/**
 * Tells whether the name after `before` is a field: not a member of something else, or a member of `this`.
 *
 * @param tokens the tokens
 * @param before the index of the token before the name
 * @returns true when it is
 */
function isField(tokens: readonly Token[], before: number): boolean {
  return textAt(tokens, before) !== '.' || textAt(tokens, before - 1) === 'this'
}

/**
 * The receiver of a `.setup(` call at `at` (the index of `setup`): `x.setup(` or `this.x.setup(`.
 *
 * @param tokens the tokens
 * @param at the index of `setup`
 * @returns the receiver's name, or null when the call isn't on a plain field
 */
function receiver(tokens: readonly Token[], at: number): string | null {
  const name = identifierAt(tokens, at - 2)
  if (name === null || textAt(tokens, at - 1) !== '.') {
    return null
  }

  return isField(tokens, at - 3) ? name : null
}

/**
 * The receiver of a call at `at` when it is `<field>.setup(`.
 *
 * @param tokens the tokens
 * @param at the index
 * @returns the receiver, or null
 */
function setupReceiver(tokens: readonly Token[], at: number): string | null {
  return textAt(tokens, at) === 'setup' && textAt(tokens, at + 1) === '(' ? receiver(tokens, at) : null
}

/**
 * Finds the `<control>.setup(...)` calls of a code-behind file.
 *
 * @param source the code-behind's text
 * @param typeOf the short type of a control by its name (undefined when it isn't one)
 * @returns the calls on known controls, and the names of the receivers that aren't controls
 */
export function setupCalls(source: string, typeOf: (name: string) => string | undefined): SetupCalls {
  const tokens = tokenize(source)
  const found: SetupCalls = { calls: [], unknown: [] }
  tokens.forEach((token, at) => {
    const name = setupReceiver(tokens, at)
    const type = name === null ? undefined : typeOf(name)
    if (type !== undefined) {
      found.calls.push(setupCall(source, [String(name), type], splitArguments(tokens, at + 1), token.line))
    } else if (name !== null) {
      found.unknown.push({ name, line: token.line })
    }
  })

  return found
}
