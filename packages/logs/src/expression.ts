// The expressions a user writes over a log's fields (`GPS.Spd * 3.6`, `rate(BARO.Alt)`), read into a tree. A language of its own:
// numbers, fields (`TABLE.Field`, `IMU[1].GyrX`), + - * / % ^, comparisons (1 or 0), parentheses and functions. Nothing in it can
// do anything but calculate.

/** An expression. */
export type Node
  = | { kind: 'number', value: number }
    | { kind: 'field', table: string, field: string }
    | { kind: 'call', name: string, args: Node[] }

/** What is wrong with an expression. */
export class ExpressionError extends Error {
  /**
   * What is wrong.
   *
   * @param code what kind of thing
   * @param at the text it is about
   */
  constructor(readonly code: 'syntax' | 'field' | 'function' | 'empty' | 'noField', readonly at: string) {
    super(`${code}: ${at}`)
  }
}

/** The words of the language. */
const WORD = new RegExp([
  '\\s*(?:(?<number>(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?)',
  '(?<name>[A-Za-z_]\\w*(?:\\[\\d+\\])?(?:\\.\\w+)?)',
  '(?<sign>==|!=|<=|>=|[-+*/%^(),<>]))',
].join('|'), 'uy')

/** The operators, those that bind the least first. */
const LEVELS = [['==', '!=', '<', '>', '<=', '>='], ['+', '-'], ['*', '/', '%']]

/** The longest expression there may be. */
const LONGEST = 1000

/** The numbers that have names. */
const CONSTANTS: Readonly<Record<string, number>> = { pi: Math.PI, e: Math.E, g: 9.80665 }

/** A word. */
interface Word {
  kind: string
  text: string
}

/**
 * The words of an expression.
 *
 * @param text the expression
 * @returns the words
 */
function wordsOf(text: string): Word[] {
  const words: Word[] = []
  const pattern = new RegExp(WORD)
  while (pattern.lastIndex < text.length) {
    const from = pattern.lastIndex
    const found = pattern.exec(text)
    if (found === null) {
      throw new ExpressionError('syntax', text.slice(from).trim())
    }
    const [kind, word] = Object.entries(found.groups!).find(([, value]) => value !== undefined)!
    words.push({ kind, text: word! })
  }

  return words
}

/** Reads the words of an expression. */
class Parser {
  private at = 0

  /**
   * A reader.
   *
   * @param words the words
   */
  constructor(private readonly words: readonly Word[]) {}

  /**
   * The expression, which is all the words.
   *
   * @returns it
   */
  whole(): Node {
    const node = this.level(0)
    if (this.at < this.words.length) {
      throw new ExpressionError('syntax', this.peek())
    }

    return node
  }

  /**
   * The next word.
   *
   * @returns its text ('' at the end)
   */
  private peek(): string {
    return this.words[this.at]?.text ?? ''
  }

  /**
   * Takes a word that must be next.
   *
   * @param text the word
   */
  private expect(text: string): void {
    if (this.peek() !== text) {
      throw new ExpressionError('syntax', this.peek())
    }
    this.at += 1
  }

  /**
   * Takes a word if it is next.
   *
   * @param texts the words it may be
   * @returns the word, or null
   */
  private takes(texts: readonly string[]): string | null {
    const text = this.peek()
    if (!texts.includes(text)) {
      return null
    }
    this.at += 1

    return text
  }

  /**
   * Operations that bind as much as a level's, or more.
   *
   * @param n the level
   * @returns the tree
   */
  private level(n: number): Node {
    const operators = LEVELS[n]
    if (operators === undefined) {
      return this.unary()
    }
    let left = this.level(n + 1)
    for (let name = this.takes(operators); name !== null; name = this.takes(operators)) {
      left = { kind: 'call', name, args: [left, this.level(n + 1)] }
    }

    return left
  }

  /**
   * A value with its sign and its power.
   *
   * @returns the tree
   */
  private unary(): Node {
    if (this.takes(['-']) !== null) {
      return { kind: 'call', name: 'neg', args: [this.unary()] }
    }
    const base = this.primary()

    return this.takes(['^']) === null ? base : { kind: 'call', name: '^', args: [base, this.unary()] }
  }

  /**
   * A number, a name, or something in parentheses.
   *
   * @returns the tree
   */
  private primary(): Node {
    const word = this.words[this.at] ?? { kind: 'sign', text: '' }
    if (word.kind === 'sign') {
      this.expect('(')
      const inner = this.level(0)
      this.expect(')')

      return inner
    }
    this.at += 1

    return word.kind === 'number' ? { kind: 'number', value: Number(word.text) } : this.named(word.text)
  }

  /**
   * A field, a function or a constant.
   *
   * @param name its name
   * @returns the tree
   */
  private named(name: string): Node {
    const dot = name.indexOf('.')
    if (dot > 0) {
      return { kind: 'field', table: name.slice(0, dot), field: name.slice(dot + 1) }
    }
    if (this.takes(['(']) !== null) {
      return { kind: 'call', name, args: this.args() }
    }
    const value = CONSTANTS[name]
    if (value === undefined) {
      throw new ExpressionError('field', name)
    }

    return { kind: 'number', value }
  }

  /**
   * The arguments of a function, up to its closing parenthesis.
   *
   * @returns them
   */
  private args(): Node[] {
    if (this.takes([')']) !== null) {
      return []
    }
    const args = [this.level(0)]
    while (this.takes([',']) !== null) {
      args.push(this.level(0))
    }
    this.expect(')')

    return args
  }
}

/**
 * Reads an expression.
 *
 * @param text the expression
 * @returns its tree; throws an ExpressionError when it is not one
 */
export function parseExpression(text: string): Node {
  const trimmed = text.trim()
  if (trimmed === '' || trimmed.length > LONGEST) {
    throw new ExpressionError('empty', '')
  }

  return new Parser(wordsOf(trimmed)).whole()
}
