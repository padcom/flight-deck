// What is asked as the app starts.
import type { InvokeResult } from '@flight-deck/commands'
import { expect, it } from 'vitest'
import { askForDefinitions, quietStart } from './firstStart'

const CLOSED: InvokeResult = { status: 'done', value: null }

const ANSWERED: InvokeResult = { status: 'done', value: { status: 'done', value: { ok: false } } }

/**
 * Starts the app.
 *
 * @param missing whether definitions are missing
 * @param answers how the dialog ends, each time
 * @returns what happened, in order
 */
async function started(missing: boolean, answers: InvokeResult[]): Promise<string[]> {
  const steps: string[] = []
  await askForDefinitions({
    definitions: {
      missing: () => Promise.resolve(missing), versions: () => Promise.resolve({}),
      download: () => Promise.resolve({ ok: true } as const),
    },
    free: () => Promise.resolve(steps.push('free')),
    ask: () => {
      steps.push('ask')

      return Promise.resolve(answers.shift()!)
    },
  })

  return steps
}

it('asks for the definitions when there are none, again until it is answered', async () => {
  expect(await started(true, [CLOSED, CLOSED, ANSWERED])).toEqual(['free', 'ask', 'free', 'ask', 'free', 'ask'])
  expect(await started(false, [])).toEqual([])
})

it('lets the user go on when the download fails', async () => {
  expect(await started(true, [ANSWERED])).toEqual(['free', 'ask'])
})

it('starts quietly for the tests', () => {
  expect([quietStart('?first=no&language=en'), quietStart('')]).toEqual([true, false])
})
