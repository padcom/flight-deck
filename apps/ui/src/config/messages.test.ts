// The generator of the specs' words: every text a page can use, as `config.<Screen>.<control>` in i18n/locales/config.en.json.
// The file is this test's snapshot: after a spec changes, `pnpm vitest run -u apps/ui/src/config/messages.test.ts` writes it
// again.
import { expect, it } from 'vitest'
import { messagesOf } from './descriptor'
import { SPECS } from './specs'

/** The characters vue-i18n's message syntax gives a meaning (and the markup a strict catalogue refuses). */
const SPECIAL = /[{}@$|<>]/gu

/**
 * A spec's text as a vue-i18n message that says it as it is.
 *
 * @param text the text
 * @returns the message
 */
function literal(text: string): string {
  return text.replaceAll(SPECIAL, c => `{'${c}'}`)
}

/**
 * Flat keys (`config.Screen.control`) as the nested catalogue.
 *
 * @param flat the messages by key
 * @returns the catalogue
 */
function nested(flat: Record<string, string>): Record<string, Record<string, Record<string, string>>> {
  const out: Record<string, Record<string, Record<string, string>>> = { config: {} }
  for (const [key, text] of Object.entries(flat)) {
    const [, screen = '', control = ''] = key.split('.')
    out.config![screen] = { ...out.config![screen], [control]: literal(text) }
  }

  return out
}

it('keeps the specs\' words in the en catalogue, under config.<Screen>.<control>', async () => {
  const flat = Object.assign({}, ...SPECS.map(spec => messagesOf(spec))) as Record<string, string>
  await expect(`${JSON.stringify(nested(flat), null, 2)}\n`).toMatchFileSnapshot('../i18n/locales/config.en.json')
})

it('makes a literal of the characters vue-i18n gives a meaning', () => {
  expect(literal('a {b} @c | d < e')).toBe('a {\'{\'}b{\'}\'} {\'@\'}c {\'|\'} d {\'<\'} e')
})
