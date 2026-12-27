// What is asked as the app starts.
import type { InvokeResult } from '@flight-deck/commands'
import { expect, it } from 'vitest'
import { askForDefinitions, quietStart } from './firstStart'

/**
 * Starts the app a few times.
 *
 * @param answer how the dialog ends
 * @param more whether definitions are missing, and whether nothing else is asked
 * @param more.missing whether definitions are missing
 * @param more.free whether nothing else is asked
 * @returns how often it was asked in two starts
 */
async function asked(answer: InvokeResult, { missing = true, free = true } = {}): Promise<number> {
  const kept = new Map<string, string>()
  let count = 0
  const start = {
    definitions: {
      missing: () => Promise.resolve(missing), versions: () => Promise.resolve({}),
      download: () => Promise.resolve({ ok: true } as const),
    },
    storage: {
      getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    },
    free: () => free,
    ask: () => {
      count += 1

      return Promise.resolve(answer)
    },
  }
  await askForDefinitions(start)
  await new Promise(resolve => {
    setTimeout(resolve)
  })
  await askForDefinitions(start)

  return count
}

const DECLINED: InvokeResult = { status: 'done', value: null }

const FAILED: InvokeResult = { status: 'done', value: { status: 'done', value: { ok: false } } }

it('asks for the definitions while there are none, until the user says no', async () => {
  expect(await asked(DECLINED)).toBe(1)
  expect(await asked(FAILED)).toBe(2)
  expect(await asked(FAILED, { missing: false })).toBe(0)
  expect(await asked(FAILED, { free: false })).toBe(0)
})

it('starts quietly for the tests', () => {
  expect([quietStart('?first=no&language=en'), quietStart('')]).toEqual([true, false])
})
