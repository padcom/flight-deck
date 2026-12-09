// The recordings there must be, by language: read from the messages (apps/ui/src/voice/messages.json, with the words in English, American and British) and
// their words in the other languages (words). Run, it prints them as JSON, for record.py.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { clipsOf } from '../../apps/ui/src/voice/clips.ts'
import { VOICE_LANGUAGES } from '../../apps/ui/src/voice/languages.ts'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const ROOT = path.join(HERE, '../..')

/** Where the recordings are: a folder for each language. */
export const CLIPS = path.join(ROOT, 'apps/ui/public/voice')

/** What was recorded, a file for each language. */
export const RECORDED = path.join(HERE, 'recorded')

const read = file => JSON.parse(readFileSync(file, 'utf8'))
const MESSAGES = read(path.join(ROOT, 'apps/ui/src/voice/messages.json'))

/**
 * The recordings of a message whose words depend on its number.
 * @param {string} id the message's name
 * @param {object} forms its words, by the number (`=2`) or the language's plural form (`one`, `few`, `other`)
 * @param {string} language the language
 * @returns {{ name: string, words: string }[]} them
 */
function formed(id, forms, language) {
  const plural = new Intl.PluralRules(language)

  return clipsOf(id, { ...MESSAGES[id], words: '{value}' }).map(({ name, words: value }) => {
    const form = [`=${value}`, plural.select(Number(value)), 'other'].find(one => Object.hasOwn(forms, one))

    return { name, words: forms[form].replace('{value}', value) }
  })
}

/**
 * The recordings of a message in another language.
 * @param {string} id the message's name
 * @param {string | object} said its words there
 * @param {string} language the language
 * @returns {{ name: string, words: string }[]} them
 */
function translated(id, said, language) {
  if (typeof said === 'object' && said.words === undefined) {
    return formed(id, said, language)
  }

  return clipsOf(id, { ...MESSAGES[id], ...typeof said === 'string' ? { words: said } : said })
}

/**
 * The recordings in a language.
 * @param {string} language the language
 * @returns {{ name: string, words: string }[]} them
 */
export function clipsIn(language) {
  if (language.startsWith('en')) {
    return Object.entries(MESSAGES).flatMap(([id, message]) => clipsOf(id, message))
  }

  return Object.entries(read(path.join(HERE, 'words', `${language}.json`)))
    .filter(([id]) => Object.hasOwn(MESSAGES, id)).flatMap(([id, said]) => translated(id, said, language))
}

/** The languages. */
export const LANGUAGES = VOICE_LANGUAGES

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(Object.fromEntries(LANGUAGES.map(language => [language, clipsIn(language)]))))
}
