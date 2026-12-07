import { expect, it } from 'vitest'
import { kIndex } from './kIndex'

it('finds the K-index, when it can be had', async () => {
  const saying = (text: string) => ({ userAgent: 'x', fetch: () => Promise.resolve(new Response(text)) })
  expect(await kIndex(saying('The estimated planetary K-index at 2100 UTC on 07 December was 2.67.\n'))).toBe(2.67)
  expect(await kIndex(saying('Not found'))).toBeNull()
  expect(await kIndex({ userAgent: 'x', fetch: () => Promise.reject(new Error('offline')) })).toBeNull()
})
