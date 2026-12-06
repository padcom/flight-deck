import { expect, it } from 'vitest'
import { RECENT_MAX, entryKey, parseRecent, serializeRecent, withUsed } from './recent'

it('keeps the one used last first, without repeats, at most RECENT_MAX', () => {
  let list = withUsed([], { id: 'a', args: {} })
  list = withUsed(list, { id: 'params.select', args: { name: 'ARMING_CHECK' } })
  list = withUsed(list, { id: 'a', args: {} })
  expect(list.map(entryKey)).toEqual(['a []', 'params.select [["name","ARMING_CHECK"]]'])

  for (let i = 0; i < 30; i++) {
    list = withUsed(list, { id: `c${i}`, args: {} })
  }
  expect(list.length).toBe(RECENT_MAX)
  expect(list[0]?.id).toBe('c29')
})

it('tells entries apart by their arguments, in any order of names', () => {
  expect(entryKey({ id: 'x', args: { a: 1, b: 2 } })).toBe(entryKey({ id: 'x', args: { b: 2, a: 1 } }))
  expect(entryKey({ id: 'x', args: { a: 1 } })).not.toBe(entryKey({ id: 'x', args: { a: 2 } }))
})

it('reads what it writes, and a damaged value as an empty list', () => {
  const list = [{ id: 'vehicle.mode', args: { mode: 'LOITER' } }]
  expect(parseRecent(serializeRecent(list))).toEqual(list)
  expect(parseRecent(undefined)).toEqual([])
  expect(parseRecent('{')).toEqual([])
  const damaged = '[1, {"id": 2}, {"id": "ok", "args": {}}, {"id": "bad", "args": {"x": []}}]'
  expect(parseRecent(damaged)).toEqual([{ id: 'ok', args: {} }])
})
