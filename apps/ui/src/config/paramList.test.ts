// The parameter list's own state: what is kept in the storage, and read back by the next window.
import { nextTick, shallowRef } from 'vue'
import { expect, it } from 'vitest'
import type { Edit } from '../backend/params'
import { createParamListState, editedFacts, listStateOf, rejectionWords, toggled } from './paramList'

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

it('adds a parameter to a list, and takes it out', () => {
  expect(toggled(['A'], 'B')).toEqual(['A', 'B'])
  expect(toggled(['A', 'B'], 'A')).toEqual(['B'])
})

it('keeps the view and the parameters of one\'s own for the next window, not the search', async () => {
  const storage = memory()
  const state = createParamListState(storage)
  expect(state.view.value).toBe('full')
  state.view.value = 'standard'
  state.own.value = ['FENCE_RADIUS']
  state.query.value = 'FENCE'
  await nextTick()
  const next = createParamListState(storage)
  expect([next.view.value, next.own.value, next.query.value]).toEqual(['standard', ['FENCE_RADIUS'], ''])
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
