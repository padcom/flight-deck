// What is known of the vehicle's mission.
import { expect, it } from 'vitest'
import type { BackendClient } from './client'
import { NOT_HELD, createMissionStore } from './mission'

const ITEM = { command: 16, frame: 3, p1: 0, p2: 0, p3: 0, p4: 0, x: 1, y: 2, z: 3, autocontinue: true }

it('knows what was read and written, not what failed half way, and nothing of another vehicle', async () => {
  let outcome: unknown = { ok: true, items: [ITEM] }
  const client = { on: () => () => undefined, request: () => Promise.resolve(outcome) } as unknown as BackendClient
  const { held, read, write, forget } = createMissionStore(client)
  await read('fence')
  expect(held.value).toEqual({ ...NOT_HELD, fence: [ITEM] })
  outcome = { ok: true }
  await write([ITEM, ITEM])
  expect(held.value.mission).toHaveLength(2)
  outcome = { ok: false, reasonKey: 'mission.failed' }
  await read()
  expect(held.value.mission).toHaveLength(2)
  await write([ITEM])
  expect(held.value.mission).toBeNull()
  outcome = { ok: true, items: [ITEM] }
  const late = read('rally')
  forget()
  await late
  expect(held.value).toEqual(NOT_HELD)
})
