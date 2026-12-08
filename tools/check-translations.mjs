// Checks the translations (apps/ui/src/i18n/locales/translations) against the English words: every language has every message
// and no other, with the same values in it (`{name}`), the same characters given as they are (`{'@'}`) and as many plural forms;
// nothing that vue-i18n would read otherwise; and the units that are changed for others (units.ts) where they are looked for.
// Exits with 1 and lists the problems when there are any.
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const LOCALES = path.join(ROOT, 'apps/ui/src/i18n/locales')
const TRANSLATIONS = path.join(LOCALES, 'translations')
const ENGLISH = [
  ...['design', 'ui-map', 'ui-instruments', 'ui-commands', 'ui-forms'].map(name => path.join(ROOT, 'packages', name, 'src/i18n/locales/en.json')),
  ...['config.en', 'pages.en', 'en'].map(name => path.join(LOCALES, `${name}.json`)),
]

/** What a message may hold: a character given as it is, and a value. */
const LITERAL = /\{'[^']*'\}/gu
const VALUE = /\{\s*\w+\s*\}/gu

/**
 * Reads a file of messages.
 * @param {string} file the file
 * @returns {object} the messages
 */
function read(file) {
  return JSON.parse(readFileSync(file, 'utf8'))
}

/**
 * The messages by their whole keys.
 * @param {object} messages the messages, nested
 * @param {string} under the key they are under
 * @returns {[string, string][]} them
 */
function flat(messages, under = '') {
  return Object.entries(messages)
    .flatMap(([key, value]) => (typeof value === 'object' ? flat(value, `${under}${key}.`) : [[`${under}${key}`, value]]))
}

/**
 * What of a kind is in a message.
 * @param {string} text the message
 * @param {RegExp} pattern the kind
 * @returns {string} it, in order
 */
function found(text, pattern) {
  return [...new Set(text.match(pattern))].sort().join(' ')
}

/** What must be the same in a message and its translation. */
const SAME = {
  'the values': text => found(text.replaceAll(LITERAL, ''), VALUE),
  'the characters given as they are': text => found(text, LITERAL),
  'the number of plural forms': text => String(text.replaceAll(LITERAL, '').split('|').length),
  'the unit at the end': text => found(text, /\((?:m|m\/s)\)$/gu),
}

/**
 * What is wrong with a translation.
 * @param {string} english the English
 * @param {string | undefined} text the translation
 * @returns {string[]} what
 */
function faults(english, text) {
  if (text === undefined || (text.trim() === '') !== (english === '')) {
    return ['is missing']
  }
  const rest = text.replaceAll(LITERAL, '').replaceAll(VALUE, '')

  return [
    ...Object.entries(SAME).filter(([, of]) => of(english) !== of(text)).map(([what]) => `has not ${what} of the English`),
    ...(/[@{}<>]/u.test(rest) ? ['has a character that vue-i18n gives a meaning'] : []),
  ]
}

const english = new Map(ENGLISH.flatMap(file => Object.entries(read(file))).flatMap(([key, value]) => flat({ [key]: value })))
const problems = readdirSync(TRANSLATIONS).flatMap((file) => {
  const words = new Map(flat(read(path.join(TRANSLATIONS, file))))

  return [
    ...[...words.keys()].filter(key => !english.has(key)).map(key => `${file}: ${key} is not in the English`),
    ...[...english].flatMap(([key, text]) => faults(text, words.get(key)).map(fault => `${file}: ${key} ${fault}`)),
  ]
})

problems.forEach(problem => console.error(problem))
console.log(problems.length === 0 ? 'Translations: all right' : `Translations: ${problems.length} problems`)
process.exitCode = problems.length === 0 ? 0 : 1
