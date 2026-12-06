// Finds InitializeComponent in a *.Designer.cs and parses its body into statements. A statement that can't be parsed is
// kept as `unparsed`, with its line, so the caller reports it.
import { Parser, type Statement, type Unparsed } from './syntax.ts'
import { type Token, tokenize } from './tokens.ts'

const HEADER = ['InitializeComponent', '(', ')', '{']
const OPENERS: Readonly<Record<string, number>> = { '(': 1, '{': 1, '[': 1, ')': -1, '}': -1, ']': -1 }

/**
 * How a token changes the nesting depth.
 *
 * @param token the token
 * @returns +1 for an opening bracket, -1 for a closing one, 0 otherwise
 */
export function depthChange(token: Token | undefined): number {
  return token?.kind === 'punct' ? OPENERS[token.text] ?? 0 : 0
}

/**
 * Finds the index of the bracket that closes the one at `open`.
 *
 * @param tokens the tokens
 * @param open the index of the opening bracket
 * @returns the index of the closing one (or the end)
 */
export function closing(tokens: readonly Token[], open: number): number {
  let depth = 0
  for (let at = open; at < tokens.length; at++) {
    depth += depthChange(tokens[at])

    if (depth === 0) {
      return at
    }
  }

  return tokens.length
}

/**
 * Finds the body of `InitializeComponent()`.
 *
 * @param tokens the file's tokens
 * @returns the indices of its first token and of its closing brace, or null when there is none
 */
export function initializeComponentBody(tokens: readonly Token[]): { from: number, to: number } | null {
  const at = tokens.findIndex((_token, index) => HEADER.every((text, offset) => tokens[index + offset]?.text === text))

  return at === -1 ? null : { from: at + 4, to: closing(tokens, at + 3) }
}

/**
 * Finds where a statement that can't be parsed ends: its `;` outside brackets.
 *
 * @param tokens the tokens
 * @param from where it starts
 * @param to where the body ends
 * @returns the index after its `;`
 */
function skipStatement(tokens: readonly Token[], from: number, to: number): number {
  let depth = 0
  for (let at = from; at < to; at++) {
    const token = tokens[at] as Token
    depth += depthChange(token)

    if (depth <= 0 && token.text === ';') {
      return at + 1
    }
  }

  return to
}

/**
 * A statement's source text, on one line.
 *
 * @param source the source
 * @param first its first token
 * @param last its last token
 * @returns the text
 */
function textOf(source: string, first: Token, last: Token | undefined): string {
  return source.slice(first.start, last?.end ?? first.end).replaceAll(/\s+/gu, ' ').trim()
}

/** A statement, parsed or not, and the index of the token after it. */
interface Parsed {
  readonly statement: Statement | Unparsed
  readonly next: number
}

/**
 * Parses one statement.
 *
 * @param source the source
 * @param tokens the tokens
 * @param from where it starts
 * @param to where the body ends
 * @returns the statement and the index after it
 */
function parseOne(source: string, tokens: readonly Token[], from: number, to: number): Parsed {
  const first = tokens[from] as Token
  const parser = new Parser(tokens, from)
  try {
    const body = parser.statementBody()

    return { statement: { ...body, line: first.line, text: textOf(source, first, tokens[parser.pos - 1]) }, next: parser.pos }
  } catch (error) {
    const next = skipStatement(tokens, from, to)
    const reason = error instanceof SyntaxError ? error.message : String(error)

    return { statement: { kind: 'unparsed', line: first.line, text: textOf(source, first, tokens[next - 1]), reason }, next }
  }
}

/**
 * Parses the statements of a Designer file's `InitializeComponent()`.
 *
 * @param source the file's text
 * @returns the statements in order, or null when the file has no InitializeComponent
 */
export function designerStatements(source: string): (Statement | Unparsed)[] | null {
  const tokens = tokenize(source)
  const body = initializeComponentBody(tokens)
  if (body === null) {
    return null
  }
  const statements: (Statement | Unparsed)[] = []
  for (let at = body.from; at < body.to;) {
    const { statement, next } = parseOne(source, tokens, at, body.to)
    statements.push(statement)
    at = Math.max(next, at + 1)
  }

  return statements
}
