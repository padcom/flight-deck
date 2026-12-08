// Checks the recordings of the spoken messages (apps/ui/src/voice): each there must be is there, says the words of the message as
// they are now, and there is no other. Exits with 1 and lists the problems when there are any; `pnpm voice` puts them right.
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { CLIPS, VOICE } from './voice/list.mjs'

const recorded = JSON.parse(readFileSync(path.join(VOICE, 'recorded.json'), 'utf8'))
const files = new Set(readdirSync(path.join(VOICE, 'clips')).filter(file => file.endsWith('.opus')).map(file => path.basename(file, '.opus')))
const wanted = new Set(CLIPS.map(({ name }) => name))
const problems = [
  ...CLIPS.filter(({ name }) => !files.has(name)).map(({ name, words }) => `${name}: not recorded ("${words}")`),
  ...CLIPS.filter(({ name, words }) => files.has(name) && recorded[name] !== words)
    .map(({ name, words }) => `${name}: says "${recorded[name]}", the message is "${words}"`),
  ...[...files, ...Object.keys(recorded)].filter(name => !wanted.has(name)).map(name => `${name}: no message has it`),
  ...wanted.size === CLIPS.length ? [] : ['two recordings have the same name'],
]

if (problems.length > 0) {
  console.error(`The spoken messages (run: pnpm voice):\n${problems.map(one => `  ${one}`).join('\n')}`)
  process.exit(1)
}

console.log(`${CLIPS.length} spoken messages are recorded.`)
