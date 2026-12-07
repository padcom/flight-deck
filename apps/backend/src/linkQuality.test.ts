// How much of what is sent arrives.
import { expect, it } from 'vitest'
import { LinkQuality } from './linkQuality'

it('says how many packets came, over the end of their numbers too', () => {
  const quality = new LinkQuality()
  const all = Array.from({ length: 50 }, (_, i) => quality.add((230 + i) % 256))
  expect(all.slice(0, 49).every(one => one === null)).toBe(true)
  expect(all[49]).toBe(100)
  const half = Array.from({ length: 25 }, (_, i) => quality.add((279 + 2 * (i + 1)) % 256))
  expect(half.at(-1)).toBe(50)
})
