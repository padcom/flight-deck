import type { RehearsalSetup, RehearsalState } from '@flight-deck/contract'
import { flushPromises } from '@vue/test-utils'
import { expect, it } from 'vitest'
import type { RehearsalBasis } from '../plan/rehearsal'
import { createRehearsalStore } from './rehearsal'
import type { ToolClient } from './toolStores'

it('follows a rehearsal, and judges it when it is over', async () => {
  let hear: (state: RehearsalState) => void = () => undefined
  let ok = true
  const client = {
    request: () => Promise.resolve(ok ? { ok } : { ok, reasonKey: 'no' }),
    on: (_: string, hears: typeof hear) => {
      hear = hears

      return () => undefined
    },
  } as unknown as ToolClient
  const store = createRehearsalStore(client, places => Promise.resolve(places.map(() => 0)), [])
  const basis = {
    kind: 'rover', items: [], home: { lat: 0, lon: 0 }, low: 0, own: true, estimate: { seconds: 0, endless: true },
    bounds: { fences: [], union: false, radius: null, top: null, zones: [], home: null, loiter: 0 },
  } as RehearsalBasis
  hear({ stage: 'flying', points: [], said: [] })
  expect(store.now.value).toBe(null)
  await store.start({} as RehearsalSetup, basis)
  expect(store.running()).toBe(true)
  hear({ stage: 'flying', points: [], said: ['a'] })
  hear({ stage: 'done', points: [], said: ['b'] })
  await flushPromises()
  expect([store.running(), store.findings.value?.length]).toEqual([false, 2])
  store.hide()
  expect(store.now.value).toBe(null)
  ok = false
  expect(await store.start({} as RehearsalSetup, basis)).toMatchObject({ ok: false })
  expect(store.now.value).toBe(null)
  await store.stop()
})
