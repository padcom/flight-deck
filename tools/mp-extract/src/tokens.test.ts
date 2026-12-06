import { expect, it } from 'vitest'
import { tokenize } from './tokens.ts'

/**
 * The values of the tokens of some source.
 *
 * @param source the source
 * @returns the values
 */
function values(source: string): (string | number)[] {
  return tokenize(source).map(token => token.value)
}

it('reads regular strings with escapes', () => {
  expect(values('"a\\"b\\\\c\\n\\u0041"')).toEqual(['a"b\\c\nA'])
})

it('reads verbatim strings, with "" for a quote and backslashes kept', () => {
  expect(values('@"C:\\dir ""quoted"""')).toEqual(['C:\\dir "quoted"'])
})

it('reads numbers with their type suffixes', () => {
  expect(values('1F 0.6F 1D 2.5M 10L 3u 0x1F -2147483648 1e3')).toEqual([1, 0.6, 1, 2.5, 10, 3, 31, '-', 2_147_483_648, 1000])
})

it('skips comments, whitespace, preprocessor lines and the byte-order mark', () => {
  const tokens = tokenize('\uFEFF#region x\n// a\n/* b\n c */ this . x ;\r\n#endregion')

  expect(tokens.map(token => token.text)).toEqual(['this', '.', 'x', ';'])
  expect(tokens[0]?.line).toBe(4)
})

it('reads characters, identifiers and two-character operators', () => {
  const tokens = tokenize('\'x\' @class a += b => c :: d')

  expect(tokens.map(token => [token.kind, token.value])).toEqual([
    ['char', 'x'],
    ['ident', 'class'],
    ['ident', 'a'],
    ['punct', '+='],
    ['ident', 'b'],
    ['punct', '=>'],
    ['ident', 'c'],
    ['punct', '::'],
    ['ident', 'd'],
  ])
})

it('counts lines across multi-line tokens', () => {
  const tokens = tokenize('@"one\ntwo"\nx')

  expect(tokens.map(token => token.line)).toEqual([1, 3])
})
