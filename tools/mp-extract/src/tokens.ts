// A tokenizer for the C# that Windows Forms' designer writes, and the code-behind around it: identifiers, numbers with
// their suffixes, strings (regular, verbatim, interpolated), characters and punctuation. Comments, whitespace and
// preprocessor lines (#region) are skipped.

/** What a token is. */
export type TokenKind = 'ident' | 'number' | 'string' | 'char' | 'punct'

/** A token, with where it is in the source. */
export interface Token {
  /** What it is. */
  readonly kind: TokenKind
  /** Its text in the source. */
  readonly text: string
  /** The value of a string, character or number literal; the text otherwise. */
  readonly value: string | number
  /** Its 1-based line. */
  readonly line: number
  /** Where it starts in the source. */
  readonly start: number
  /** Where it ends in the source (exclusive). */
  readonly end: number
}

/** A token's kind, value and end, as a lexer reads it. */
interface Lexed {
  readonly kind: TokenKind | null
  readonly value: string | number
  readonly end: number
}

/** A lexer: what starts at `pos`, or null when it isn't its kind of token. */
type Lexer = (source: string, pos: number) => Lexed | null

const PUNCTUATION = ['+=', '-=', '==', '!=', '=>', '&&', '||', '??', '::', '<=', '>=', '++', '--']
/**
 * Matches a sticky regular expression at a position of the source.
 *
 * @param pattern the expression, with the `y` flag
 * @param source the source
 * @param pos where it must match
 * @returns the match, or null
 */
function matchAt(pattern: RegExp, source: string, pos: number): RegExpExecArray | null {
  pattern.lastIndex = pos

  return pattern.exec(source)
}

const EXPONENT = String.raw`(?:e[+-]?\d+)?`
const NUMBER = new RegExp(
  String.raw`(?:0x(?<hex>[\da-f_]+)|(?<decimal>\d[\d_]*(?:\.\d[\d_]*)?${EXPONENT}|\.\d[\d_]*${EXPONENT}))(?:ul|lu|[dflmu])?`,
  'iuy',
)
const HEX_ESCAPES = new Set(['u', 'x'])
const ESCAPES: Readonly<Record<string, string>> = { n: '\n', r: '\r', t: '\t', 0: '\0', a: '\u0007', b: '\b', f: '\f', v: '\v' }

/**
 * Skips whitespace, comments and preprocessor lines.
 *
 * @param source the source
 * @param pos where to start
 * @returns null-kind token covering what was skipped, or null when nothing is to skip
 */
function lexTrivia(source: string, pos: number): Lexed | null {
  const match = matchAt(/\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*/uy, source, pos)

  return match === null ? null : { kind: null, value: '', end: pos + match[0].length }
}

/**
 * Reads the escape sequence after a backslash.
 *
 * @param source the source
 * @param pos where the character after the backslash is
 * @returns the character and where the sequence ends
 */
function escapeAt(source: string, pos: number): { text: string, end: number } {
  const char = source.charAt(pos)
  const hex = HEX_ESCAPES.has(char) ? matchAt(/[\da-f]{1,4}/iuy, source, pos + 1) : null
  if (hex === null) {
    return { text: ESCAPES[char] ?? char, end: pos + 1 }
  }

  return { text: String.fromCodePoint(Number.parseInt(hex[0], 16)), end: pos + 1 + hex[0].length }
}

/**
 * Reads a regular string or character literal, with escapes.
 *
 * @param source the source
 * @param pos where its opening quote is
 * @param quote the quote character
 * @returns the text and where it ends
 */
function quoted(source: string, pos: number, quote: string): { text: string, end: number } {
  let text = ''
  let at = pos + 1
  while (at < source.length && source.charAt(at) !== quote) {
    const next = source.charAt(at) === '\\' ? escapeAt(source, at + 1) : { text: source.charAt(at), end: at + 1 }
    text += next.text
    at = next.end
  }

  return { text, end: at + 1 }
}

/**
 * Reads a verbatim string (`@"..."`, with `""` for a quote).
 *
 * @param source the source
 * @param pos where its opening quote is
 * @returns the text and where it ends
 */
function verbatim(source: string, pos: number): { text: string, end: number } {
  const match = matchAt(/"(?<body>(?:[^"]|"")*)"/uy, source, pos)
  const body = match?.groups?.body ?? source.slice(pos + 1)

  return { text: body.replaceAll('""', '"'), end: pos + body.length + 2 }
}

/**
 * Lexes a string: regular, verbatim (`@"`) or interpolated (`$"`, kept as its raw text).
 *
 * @param source the source
 * @param pos where to start
 * @returns the string, or null
 */
function lexString(source: string, pos: number): Lexed | null {
  const prefix = matchAt(/(?:@\$|\$@|@|\$)?"/uy, source, pos)?.[0]
  if (prefix === undefined) {
    return null
  }
  const open = pos + prefix.length - 1
  const read = prefix.includes('@') ? verbatim(source, open) : quoted(source, open, '"')

  return { kind: 'string', value: read.text, end: read.end }
}

/**
 * Lexes a character literal.
 *
 * @param source the source
 * @param pos where to start
 * @returns the character, or null
 */
function lexChar(source: string, pos: number): Lexed | null {
  if (source.charAt(pos) !== '\'') {
    return null
  }
  const read = quoted(source, pos, '\'')

  return { kind: 'char', value: read.text, end: read.end }
}

/**
 * Lexes a number: decimal or hexadecimal, with an exponent and a type suffix (F, D, M, L, U, UL).
 *
 * @param source the source
 * @param pos where to start
 * @returns the number, or null
 */
function lexNumber(source: string, pos: number): Lexed | null {
  const match = matchAt(NUMBER, source, pos)
  if (match === null) {
    return null
  }
  const { hex, decimal } = match.groups as { hex?: string, decimal?: string }
  const value = hex === undefined ? Number(String(decimal).replaceAll('_', '')) : Number.parseInt(hex.replaceAll('_', ''), 16)

  return { kind: 'number', value, end: pos + match[0].length }
}

/**
 * Lexes an identifier or keyword (`@class` is the identifier `class`).
 *
 * @param source the source
 * @param pos where to start
 * @returns the identifier, or null
 */
function lexIdentifier(source: string, pos: number): Lexed | null {
  const match = matchAt(/@?[\p{L}_][\p{L}\p{N}_]*/uy, source, pos)

  return match === null ? null : { kind: 'ident', value: match[0].replace(/^@/u, ''), end: pos + match[0].length }
}

/**
 * Lexes punctuation: the two-character operators, or any other single character.
 *
 * @param source the source
 * @param pos where to start
 * @returns the punctuation
 */
function lexPunctuation(source: string, pos: number): Lexed {
  const text = PUNCTUATION.find(candidate => source.startsWith(candidate, pos)) ?? source.charAt(pos)

  return { kind: 'punct', value: text, end: pos + text.length }
}

const LEXERS: Lexer[] = [lexTrivia, lexString, lexChar, lexNumber, lexIdentifier, lexPunctuation]

/**
 * Counts the line breaks in part of the source.
 *
 * @param source the source
 * @param from where to start
 * @param to where to stop (exclusive)
 * @returns how many there are
 */
function newlines(source: string, from: number, to: number): number {
  let count = 0
  for (let at = source.indexOf('\n', from); at !== -1 && at < to; at = source.indexOf('\n', at + 1)) {
    count++
  }

  return count
}

/**
 * Splits C# source into tokens.
 *
 * @param source the source (a byte-order mark is whitespace)
 * @returns its tokens, in order
 */
export function tokenize(source: string): Token[] {
  const tokens: Token[] = []
  let line = 1
  for (let pos = 0; pos < source.length;) {
    const lexed = LEXERS.reduce<Lexed | null>((found, lexer) => found ?? lexer(source, pos), null)
    const { kind, value, end } = lexed ?? lexPunctuation(source, pos)
    if (kind !== null) {
      tokens.push({ kind, text: source.slice(pos, end), value, line, start: pos, end })
    }
    line += newlines(source, pos, end)
    pos = end
  }

  return tokens
}
