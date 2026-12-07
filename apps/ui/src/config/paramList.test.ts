// The parameter list's own state: the starred and the recently used parameters, the view and the grouping kept in the storage
// and read back by the next window.
import { nextTick, shallowRef } from 'vue'
import { expect, it } from 'vitest'
import type { Edit } from '../backend/params'
import { RECENT_MAX, createParamListState, editedFacts, listStateOf, rejectionWords, toggled, usedFirst } from './paramList'

/**
 * A storage in memory.
 *
 * @returns the storage and what it holds
 */
function memory() {
  const kept: Record<string, string> = {}

  return {
    kept, getItem: (key: string) => kept[key] ?? null, setItem: (key: string, value: string) => { kept[key] = value },
    removeItem: () => undefined,
  }
}

it('stars and unstars a parameter', () => {
  expect(toggled(['A'], 'B')).toEqual(['A', 'B'])
  expect(toggled(['A', 'B'], 'A')).toEqual(['B'])
})

it('puts the parameter used first, once, and keeps the newest few', () => {
  expect(usedFirst(['A', 'B', 'C'], 'B')).toEqual(['B', 'A', 'C'])
  const many = Array.from({ length: RECENT_MAX }, (_, i) => `P${i}`)
  expect(usedFirst(many, 'NEW')).toEqual(['NEW', ...many.slice(0, RECENT_MAX - 1)])
})

it('keeps the favourites, the recently used, the view and the grouping for the next window', async () => {
  const storage = memory()
  const state = createParamListState(storage)
  expect(state.view.value).toBe('full')
  expect(state.groupBy.value).toBe('name')
  state.star('FENCE_RADIUS')
  state.use('RTL_ALT')
  state.use('FENCE_RADIUS')
  state.view.value = 'standard'
  state.groupBy.value = 'metadata'
  state.query.value = 'FENCE'
  await nextTick()
  const next = createParamListState(storage)
  expect(next.favourites.value).toEqual(['FENCE_RADIUS'])
  expect(next.recent.value).toEqual(['FENCE_RADIUS', 'RTL_ALT'])
  expect(next.view.value).toBe('standard')
  expect(next.groupBy.value).toBe('metadata')
  expect(next.query.value).toBe('')
})

it('says how the download stands as the list says it', () => {
  expect(listStateOf({ kind: 'none' })).toBe('none')
  expect(listStateOf({ kind: 'downloading', received: 1, total: 2, method: null })).toBe('loading')
  expect(listStateOf({ kind: 'failed', error: 'x' })).toBe('failed')
  expect(listStateOf({ kind: 'ready', count: 2, complete: true, source: 'ftp' })).toBe('complete')
  expect(listStateOf({ kind: 'ready', count: 2, complete: false, source: 'list' })).toBe('incomplete')
})

it('gives the facts of the parameters with an edit, and the rejections in words', () => {
  const edits = new Map<string, Edit>([
    ['A', { draft: 2, basis: 1, write: 'idle' }],
    ['B', { draft: 5, basis: 1, write: 'rejected', rejection: { key: 'params.notSet', params: { name: 'B' } } }],
  ])
  const store = {
    edits: shallowRef<ReadonlyMap<string, Edit>>(edits),
    facts: (name: string) => ({ ...edits.get(name)!, vehicle: 1 }),
  }
  expect(Object.keys(editedFacts(store))).toEqual(['A', 'B'])
  expect(editedFacts(store).A).toMatchObject({ vehicle: 1, draft: 2 })
  expect(rejectionWords(store, (key, words) => `${key} ${String(words.name)}`)).toEqual({ B: 'params.notSet B' })
})
