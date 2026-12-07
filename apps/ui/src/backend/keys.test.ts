// The passphrases of signing that are kept.
import { expect, it } from 'vitest'
import { createKeys } from './keys'

it('keeps passphrases sealed, and only when something can seal them', async () => {
  const keys = createKeys({ seal: text => Promise.resolve(`<${text}>`), open: sealed => Promise.resolve(sealed.slice(1, -1)) })
  expect(await keys.keep('one', 'abc')).toBe(true)
  expect(keys.kept.value).toEqual({ one: '<abc>' })
  expect(await keys.open('one')).toBe('abc')
  keys.forget('one')
  expect(keys.kept.value).toEqual({})
  const none = createKeys()
  expect([await none.keep('one', 'abc'), await none.open('one')]).toEqual([false, null])
})
