// The recordings there must be: read from the messages (apps/ui/src/voice). Run, it prints them as JSON, for record.py.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { clipsOf } from '../../apps/ui/src/voice/clips.ts'

/** Where the messages and the recordings are. */
export const VOICE = fileURLToPath(new URL('../../apps/ui/src/voice', import.meta.url))

/** The recordings there must be: name and words. */
export const CLIPS = Object.entries(JSON.parse(readFileSync(path.join(VOICE, 'messages.json'), 'utf8')))
  .flatMap(([id, message]) => clipsOf(id, message))

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(CLIPS))
}
