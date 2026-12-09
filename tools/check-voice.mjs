// Checks the recordings of the spoken messages (apps/ui/public/voice), in every language the voice speaks: each there must be is there,
// says the words of the message as they are now, and there is no other; and every language has the messages English has. Exits with
// 1 and lists the problems when there are any.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { CLIPS, LANGUAGES, RECORDED, clipsIn } from './voice/list.mjs'

const ENGLISH = clipsIn('en').map(({ name }) => name)

/**
 * The recordings that are there.
 * @param {string} language the language
 * @returns {Set<string>} their names
 */
function filesIn(language) {
  const folder = path.join(CLIPS, language)

  return new Set(existsSync(folder) ? readdirSync(folder).map(file => path.basename(file, '.opus')) : [])
}

/**
 * What was recorded.
 * @param {string} language the language
 * @returns {Record<string, string>} the words by name
 */
function recordedIn(language) {
  const file = path.join(RECORDED, `${language}.json`)

  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
}

/**
 * What is wrong with a language.
 * @param {string} language the language
 * @returns {string[]} the problems
 */
function problemsIn(language) {
  const [clips, files, recorded] = [clipsIn(language), filesIn(language), recordedIn(language)]
  const wanted = new Set(clips.map(({ name }) => name))

  return [
    ...ENGLISH.filter(name => !wanted.has(name)).map(name => `${name}: no words (tools/voice/words/${language}.json)`),
    ...clips.filter(({ words }) => words.includes('{value}')).map(({ name, words }) => `${name}: no value for "${words}"`),
    ...clips.filter(({ name }) => !files.has(name)).map(({ name, words }) => `${name}: not recorded ("${words}")`),
    ...clips.filter(({ name, words }) => files.has(name) && recorded[name] !== words)
      .map(({ name, words }) => `${name}: says "${recorded[name]}", the message is "${words}"`),
    ...[...files].filter(name => !wanted.has(name)).map(name => `${name}: no message has it`),
  ].map(problem => `  ${language} ${problem}`)
}

const problems = LANGUAGES.flatMap(problemsIn)

if (problems.length > 0) {
  console.error(`The spoken messages (add the words, then run: pnpm voice):\n${problems.join('\n')}`)
  process.exit(1)
}

console.log(`${ENGLISH.length} spoken messages are recorded in ${LANGUAGES.join(', ')}.`)
