import { expect, it } from 'vitest'
import { CanAllocator } from './canAllocate'

const OWN = Array.from({ length: 16 }, (_, i) => i + 1)
const part = (from: number, to: number, first = false) => (
  { id: (0x1234 << 10) | (1 << 8), data: Uint8Array.from([first ? 1 : 0, ...OWN.slice(from, to), 0xC0]) }
)

it('gives a number to a node that has none, in three parts, and the same one again', () => {
  const taken = new Set([125])
  const allocator = new CanAllocator(id => taken.has(id), 0)
  expect(allocator.hear(part(0, 6, true), 1000)).toEqual([])
  const ask = () => [part(0, 6, true), part(6, 12), part(12, 16)].map(frame => allocator.hear(frame, 5000))
  const [first, second, third] = ask()
  expect([...first![0]!.data.slice(0, 7)]).toEqual([0, 1, 2, 3, 4, 5, 6])
  expect(first![0]!.id & 0xffffff).toBe((1 << 8) | 127)
  expect([second!.length, third!.length]).toEqual([3, 3])
  expect(third![0]!.data[2]! >> 1).toBe(124)
  expect(ask()[2]![0]!.data[2]! >> 1).toBe(124)
  expect(allocator.hear(part(6, 12), 6000)).toEqual([])
  expect(allocator.hear({ id: (341 << 8) | 42, data: new Uint8Array(8) }, 6000)).toEqual([])
})
