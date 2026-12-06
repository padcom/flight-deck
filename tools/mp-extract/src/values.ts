// The values of the designer's expressions that a spec keeps: literals, negative numbers, casts of them, enumeration
// members, `new decimal(new int[] {...})`, `new Point(x, y)`, strings from the resources, and concatenations of strings.
import type { Expr } from './syntax.ts'

/** A value a spec can hold. */
export type Value = string | number | boolean | null | readonly number[]

/** Looks up a string resource by its key (`resources.GetString("key")`). */
export type Strings = (key: string) => string | undefined

/** What an evaluator needs: the resources, and the evaluation of sub-expressions. */
interface Scope {
  /** The string resources. */
  readonly strings: Strings
  /** Evaluates a sub-expression. */
  readonly evaluate: (expr: Expr) => Value | undefined
}

/** Evaluates one kind of expression; undefined when it can't. */
type Evaluator<K extends Expr['kind']> = (expr: Extract<Expr, { kind: K }>, scope: Scope) => Value | undefined

/**
 * Decodes the four integers of `new decimal(new int[] { lo, mid, hi, flags })`.
 *
 * @param bits the four integers
 * @returns the number
 */
export function decimalFromBits(bits: readonly number[]): number {
  const [lo, mid, hi, flags] = [0, 1, 2, 3].map(index => Math.trunc(Number(bits[index])) || 0) as [number, number, number, number]
  const magnitude = (BigInt(hi >>> 0) << 64n) + (BigInt(mid >>> 0) << 32n) + BigInt(lo >>> 0)
  const value = Number(magnitude) / 10 ** ((flags >> 16) & 0xFF)

  return (flags & 0x80_00_00_00) === 0 ? value : -value
}

/**
 * Tells whether a callee is `resources.GetString`.
 *
 * @param callee the callee
 * @returns true when it is
 */
function isGetString(callee: Expr): boolean {
  return callee.kind === 'name' && callee.parts.join('.') === 'resources.GetString'
}

/**
 * The value of a string literal.
 *
 * @param expr the expression, if any
 * @returns the string, or undefined when the expression isn't a string literal
 */
export function stringLiteral(expr: Expr | undefined): string | undefined {
  return expr?.kind === 'literal' && typeof expr.value === 'string' ? expr.value : undefined
}

/**
 * The key of `resources.GetString("key")`.
 *
 * @param expr the expression
 * @returns the key, or undefined when the expression is something else
 */
export function resourceKey(expr: Expr): string | undefined {
  if (expr.kind !== 'call' || !isGetString(expr.callee)) {
    return undefined
  }

  return stringLiteral(expr.args[0])
}

/**
 * A literal's value.
 *
 * @param expr the literal
 * @returns its value
 */
function literal(expr: Extract<Expr, { kind: 'literal' }>): Value {
  return expr.value
}

/**
 * A cast's value: the value cast.
 *
 * @param expr the cast
 * @param scope the scope
 * @returns the value
 */
function cast(expr: Extract<Expr, { kind: 'cast' }>, scope: Scope): Value | undefined {
  return scope.evaluate(expr.expr)
}

/**
 * A signed number, `-100`.
 *
 * @param expr the unary expression
 * @param scope the scope
 * @returns the number, or undefined when it isn't a signed number
 */
function unary(expr: Extract<Expr, { kind: 'unary' }>, scope: Scope): Value | undefined {
  const value = scope.evaluate(expr.operand)
  if (typeof value !== 'number') {
    return undefined
  }

  return expr.op === '-' ? -value : value
}

/**
 * An enumeration member or constant, `System.Windows.Forms.DockStyle.Fill`, or a resource,
 * `global::MissionPlanner.Properties.Resources.x`: its last part.
 *
 * @param expr the name
 * @returns the last part, or undefined for a field of `this` or a bare name
 */
function name(expr: Extract<Expr, { kind: 'name' }>): Value | undefined {
  return expr.parts.length > 1 && expr.parts[0] !== 'this' ? expr.parts.at(-1) : undefined
}

/**
 * `resources.GetString("key")`: the string.
 *
 * @param expr the call
 * @param scope the scope
 * @returns the string, or undefined
 */
function call(expr: Extract<Expr, { kind: 'call' }>, scope: Scope): Value | undefined {
  const key = resourceKey(expr)

  return key === undefined ? undefined : scope.strings(key)
}

/**
 * A concatenation of strings.
 *
 * @param expr the binary expression
 * @param scope the scope
 * @returns the string, or undefined
 */
function binary(expr: Extract<Expr, { kind: 'binary' }>, scope: Scope): Value | undefined {
  const parts = [scope.evaluate(expr.left), scope.evaluate(expr.right)]

  return expr.op === '+' && parts.every(part => typeof part === 'string') ? parts.join('') : undefined
}

/**
 * The values an argument of `new T(...)` gives: its value, or the items of an array.
 *
 * @param arg the argument
 * @param scope the scope
 * @returns the values
 */
function creationArgument(arg: Expr, scope: Scope): (Value | undefined)[] {
  return arg.kind === 'new' ? (arg.items ?? []).map(scope.evaluate) : [scope.evaluate(arg)]
}

/**
 * A decimal from its constructor's arguments: one number, or the four integers of its bits.
 *
 * @param numbers the arguments
 * @returns the number
 */
function decimalOf(numbers: readonly number[]): number {
  return numbers.length === 1 ? Number(numbers[0]) : decimalFromBits(numbers)
}

/**
 * `new decimal(...)`, `new Point(x, y)`, `new Size(w, h)`: numbers.
 *
 * @param expr the creation
 * @param scope the scope
 * @returns a decimal's number, or the arguments' numbers, or undefined when they aren't all numbers
 */
function creation(expr: Extract<Expr, { kind: 'new' }>, scope: Scope): Value | undefined {
  const numbers = expr.args.flatMap(arg => creationArgument(arg, scope))
  if (expr.items !== null || !numbers.every((value): value is number => typeof value === 'number')) {
    return undefined
  }

  return /(?:^|\.)decimal$/iu.test(expr.type) ? decimalOf(numbers) : numbers
}

const EVALUATORS: { readonly [K in Expr['kind']]?: Evaluator<K> } = { literal, cast, unary, name, call, binary, new: creation }

/**
 * Evaluates a designer expression to a value a spec can keep.
 *
 * @param expr the expression
 * @param strings the string resources
 * @returns the value, or undefined when it isn't one of the kinds a spec keeps
 */
export function evaluate(expr: Expr, strings: Strings): Value | undefined {
  const evaluator = EVALUATORS[expr.kind] as Evaluator<Expr['kind']> | undefined
  const scope: Scope = { strings, evaluate: sub => evaluate(sub, strings) }

  return evaluator?.(expr, scope)
}
