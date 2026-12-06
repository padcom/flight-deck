// A parser for the expressions and statements Windows Forms' designer writes: member chains, calls, `new` with
// arguments and initializers, casts, typeof, unary and binary operators, assignments, `+=` and local declarations.
// It is not a C# parser: anything else fails with a SyntaxError that names the line.
import type { Token } from './tokens.ts'

/** An expression. */
export type Expr
  = | { readonly kind: 'literal', readonly value: string | number | boolean | null }
    | { readonly kind: 'name', readonly parts: readonly string[] }
    | { readonly kind: 'member', readonly object: Expr, readonly name: string }
    | { readonly kind: 'call', readonly callee: Expr, readonly args: readonly Expr[] }
    | { readonly kind: 'index', readonly object: Expr, readonly args: readonly Expr[] }
    | { readonly kind: 'new', readonly type: string, readonly args: readonly Expr[], readonly items: readonly Expr[] | null }
    | { readonly kind: 'cast', readonly type: string, readonly expr: Expr }
    | { readonly kind: 'typeof', readonly type: string }
    | { readonly kind: 'unary', readonly op: string, readonly operand: Expr }
    | { readonly kind: 'binary', readonly op: string, readonly left: Expr, readonly right: Expr }
    | { readonly kind: 'init', readonly name: string, readonly value: Expr }

/** What a statement says. */
export type StatementBody
  = | { readonly kind: 'local', readonly type: string, readonly name: string, readonly value: Expr | null }
    | { readonly kind: 'assign', readonly op: string, readonly target: Expr, readonly value: Expr }
    | { readonly kind: 'expr', readonly expr: Expr }

/** A statement, with where it is and its source text. */
export type Statement = StatementBody & { readonly line: number, readonly text: string }

/** A statement that could not be parsed. */
export interface Unparsed {
  /** Always 'unparsed'. */
  readonly kind: 'unparsed'
  /** Its line. */
  readonly line: number
  /** Its source text. */
  readonly text: string
  /** Why it could not be parsed. */
  readonly reason: string
}

const BINARY = new Set(['|', '&', '+', '-', '*', '/', '^', '%', '==', '!=', '<', '>', '<=', '>=', '&&', '||', '??'])
const UNARY = new Set(['-', '+', '!', '~'])
const LITERALS = new Map<string, boolean | null>([['true', true], ['false', false], ['null', null]])
const POSTFIX = new Set(['.', '::', '(', '['])
const ASSIGNMENTS = new Set(['=', '+=', '-='])
const CLOSERS: Readonly<Record<string, string>> = { '(': ')', '[': ']' }
const END: Token = { kind: 'punct', text: '', value: '', line: 0, start: 0, end: 0 }

/**
 * Tells whether a token is punctuation in a set.
 *
 * @param token the token
 * @param set the punctuation
 * @returns true when it is
 */
function punctuationIn(token: Token, set: ReadonlySet<string>): boolean {
  return token.kind === 'punct' && set.has(token.text)
}

/** Reads expressions and statements from a list of tokens. */
export class Parser {
  /** The position of the next token. */
  pos: number

  /** The tokens. */
  private readonly tokens: readonly Token[]

  /**
   * A parser of `tokens`, from `pos`.
   *
   * @param tokens the tokens
   * @param pos where to start
   */
  constructor(tokens: readonly Token[], pos: number) {
    this.tokens = tokens
    this.pos = pos
  }

  /**
   * The token at an offset from the next one.
   *
   * @param offset how far ahead
   * @returns the token, or an empty punctuation token after the end
   */
  peek(offset: number): Token {
    return this.tokens[this.pos + offset] ?? END
  }

  /**
   * Tells whether the token at an offset is this punctuation or identifier (not a string with this text).
   *
   * @param text the text
   * @param offset how far ahead
   * @returns true when it is
   */
  is(text: string, offset = 0): boolean {
    const token = this.peek(offset)

    return token.text === text && token.kind !== 'string' && token.kind !== 'char'
  }

  /**
   * Takes the next token, whatever it is.
   *
   * @returns the token
   */
  next(): Token {
    const token = this.peek(0)
    if (token === END) {
      throw new SyntaxError('unexpected end')
    }
    this.pos++

    return token
  }

  /**
   * Takes the next token, which must have this text.
   *
   * @param text the text it must have
   * @returns the token
   */
  take(text: string): Token {
    const token = this.peek(0)
    if (!this.is(text)) {
      throw new SyntaxError(`expected ${text} at line ${token.line}, found ${token.text || 'the end'}`)
    }

    return this.next()
  }

  /**
   * Takes an identifier.
   *
   * @returns its name
   */
  identifier(): string {
    const token = this.next()
    if (token.kind !== 'ident') {
      throw new SyntaxError(`expected a name at line ${token.line}, found ${token.text}`)
    }

    return String(token.value)
  }

  /**
   * Reads a type name: a dotted name, with generic arguments and array brackets.
   *
   * @returns the type as written, without whitespace
   */
  type(): string {
    let type = this.identifier()
    while (this.is('.') || this.is('::')) {
      type += this.next().text + this.identifier()
    }
    type += this.is('<') ? this.typeArguments() : ''

    return type + this.arrayBrackets()
  }

  /**
   * Reads the `[]` after a type.
   *
   * @returns them as written
   */
  private arrayBrackets(): string {
    let brackets = ''
    while (this.is('[') && this.is(']', 1)) {
      brackets += `${this.next().text}${this.next().text}`
    }

    return brackets
  }

  /**
   * Reads generic arguments, `<A, B>`.
   *
   * @returns them as written
   */
  private typeArguments(): string {
    const parts = [this.take('<').text, this.type()]
    while (this.is(',')) {
      parts.push(this.next().text, this.type())
    }

    return parts.join('') + this.take('>').text
  }

  /**
   * Reads an expression: unary operands joined by binary operators, left to right (precedence doesn't matter here).
   *
   * @returns the expression
   */
  expression(): Expr {
    let left = this.unary()
    while (punctuationIn(this.peek(0), BINARY)) {
      const { text: op } = this.next()
      left = { kind: 'binary', op, left, right: this.unary() }
    }

    return left
  }

  /**
   * Reads a unary expression, a cast or a postfix expression.
   *
   * @returns the expression
   */
  private unary(): Expr {
    if (punctuationIn(this.peek(0), UNARY)) {
      const { text: op } = this.next()

      return { kind: 'unary', op, operand: this.unary() }
    }

    return this.isCast() ? this.cast() : this.postfix(this.primary())
  }

  /**
   * Tells whether a cast starts here: `(Type)` followed by `(`, a name or a literal.
   *
   * @returns true when it does
   */
  private isCast(): boolean {
    const start = this.pos
    try {
      this.take('(')
      this.type()
      this.take(')')
      const next = this.peek(0)

      return next !== END && (next.kind !== 'punct' || next.text === '(')
    } catch {
      return false
    } finally {
      this.pos = start
    }
  }

  /**
   * Reads a cast.
   *
   * @returns the cast
   */
  private cast(): Expr {
    this.take('(')
    const type = this.type()
    this.take(')')

    return { kind: 'cast', type, expr: this.unary() }
  }

  /**
   * Reads member accesses, calls and indexers after an expression.
   *
   * @param start the expression
   * @returns the whole expression
   */
  private postfix(start: Expr): Expr {
    let expr = start
    while (punctuationIn(this.peek(0), POSTFIX)) {
      expr = this.postfixOne(expr)
    }

    return expr
  }

  /**
   * Reads one member access, call or indexer.
   *
   * @param expr the expression it applies to
   * @returns the new expression
   */
  private postfixOne(expr: Expr): Expr {
    const { text: opener } = this.next()
    if (opener === '(') {
      return { kind: 'call', callee: expr, args: this.list(')') }
    }
    if (opener === '[') {
      return { kind: 'index', object: expr, args: this.list(']') }
    }
    const name = this.identifier()

    return expr.kind === 'name' ? { kind: 'name', parts: [...expr.parts, name] } : { kind: 'member', object: expr, name }
  }

  /**
   * Reads a comma-separated list up to a closing token, which it takes. A trailing comma is allowed.
   *
   * @param close the closing token
   * @returns the expressions
   */
  list(close: string): Expr[] {
    const items: Expr[] = []
    while (!this.is(close)) {
      items.push(this.item())

      if (!this.is(close)) {
        this.take(',')
      }
    }
    this.take(close)

    return items
  }

  /**
   * Reads a list item: an expression, a nested initializer `{...}`, or a member initializer `Name = value`.
   *
   * @returns the expression
   */
  private item(): Expr {
    if (this.is('{')) {
      return { kind: 'new', type: '', args: [], items: this.initializer() }
    }
    if (this.peek(0).kind === 'ident' && this.is('=', 1)) {
      const name = this.identifier()

      return { kind: 'init', name, value: this.initialValue() }
    }

    return this.expression()
  }

  /**
   * Reads a primary expression: a literal, a name, `new`, `typeof` or a parenthesised expression.
   *
   * @returns the expression
   */
  private primary(): Expr {
    const token = this.next()
    if (token.kind === 'ident') {
      return this.word(token)
    }
    if (token.kind !== 'punct') {
      return { kind: 'literal', value: token.value }
    }

    return this.parenthesised(token)
  }

  /**
   * Turns an identifier into a keyword's expression, a literal or a name.
   *
   * @param token the identifier, already taken
   * @returns the expression
   */
  private word(token: Token): Expr {
    if (token.text === 'new') {
      return this.creation()
    }
    if (token.text === 'typeof') {
      return this.typeOf()
    }
    const literal = LITERALS.get(token.text)

    return literal === undefined ? { kind: 'name', parts: [String(token.value)] } : { kind: 'literal', value: literal }
  }

  /**
   * Reads a parenthesised expression, after its `(`.
   *
   * @param token the punctuation, already taken
   * @returns the expression
   */
  private parenthesised(token: Token): Expr {
    if (token.text !== '(') {
      throw new SyntaxError(`unexpected ${token.text} at line ${token.line}`)
    }
    const expr = this.expression()
    this.take(')')

    return expr
  }

  /**
   * Reads `typeof(Type)`, after `typeof`.
   *
   * @returns the expression
   */
  private typeOf(): Expr {
    this.take('(')
    const type = this.type()
    this.take(')')

    return { kind: 'typeof', type }
  }

  /**
   * Reads an object or array creation, after `new`: `new T(args)`, `new T(args) { ... }`, `new T[] { ... }`,
   * `new T[n]`, `new[] { ... }`.
   *
   * @returns the expression
   */
  private creation(): Expr {
    const type = this.is('[') ? '[]' : this.type()
    const args = this.creationArguments()

    return { kind: 'new', type, args, items: this.is('{') ? this.initializer() : null }
  }

  /**
   * Reads the `(args)` or `[size]` of a creation, if any.
   *
   * @returns the arguments
   */
  private creationArguments(): Expr[] {
    const close = CLOSERS[this.peek(0).text]
    if (close === undefined) {
      return []
    }
    this.next()

    return this.list(close)
  }

  /**
   * Reads a collection or object initializer, `{ ... }`.
   *
   * @returns its items
   */
  private initializer(): Expr[] {
    this.take('{')

    return this.list('}')
  }

  /**
   * Reads a statement, up to and including its `;`.
   *
   * @returns the statement, without its line and text
   */
  statementBody(): StatementBody {
    const local = this.localDeclaration()
    if (local !== null) {
      return local
    }
    const expr = this.expression()
    if (!punctuationIn(this.peek(0), ASSIGNMENTS)) {
      this.take(';')

      return { kind: 'expr', expr }
    }
    const { text: op } = this.next()
    const value = this.expression()
    this.take(';')

    return { kind: 'assign', op, target: expr, value }
  }

  /**
   * Reads a local declaration, `Type name = value;` or `Type name;`, if one starts here.
   *
   * @returns the declaration, or null (and nothing read) when there isn't one
   */
  private localDeclaration(): StatementBody | null {
    const start = this.pos
    try {
      const type = this.type()
      const name = this.identifier()
      const value = this.is('=') ? this.initialValue() : null
      this.take(';')

      return { kind: 'local', type, name, value }
    } catch {
      this.pos = start

      return null
    }
  }

  /**
   * Reads `= value` of a declaration or an initializer.
   *
   * @returns the value
   */
  private initialValue(): Expr {
    this.take('=')

    return this.expression()
  }
}
