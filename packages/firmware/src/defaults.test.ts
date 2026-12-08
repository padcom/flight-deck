import { expect, it } from 'vitest'
import { withDefaults } from './defaults'

const MAGIC = [...[...'PARMDEF'].map(c => c.charCodeAt(0)), 0x55, 0x37, 0xF4, 0xA0, 0x38, 0x5D, 0x48, 0x5B]

it('puts parameters into an image, where there is room for them', () => {
  const image = Uint8Array.of(80, 80, ...MAGIC, 4, 0, 0, 0, 9, 9, 9, 9, 7)
  expect([...withDefaults(image, 'A,\r1').slice(17)]).toEqual([4, 0, 3, 0, 65, 44, 49, 9, 7])
  expect(() => withDefaults(image, 'A,123')).toThrow('tooLong')
  expect(() => withDefaults(Uint8Array.of(80, 65), 'A')).toThrow('noRoom')
})

it('leaves the image it is given as it was, wherever it is in memory', () => {
  const memory = Buffer.alloc(64, 9)
  const image = memory.subarray(20)
  image.set([...MAGIC, 4, 0, 0, 0])
  const before = Buffer.from(memory)
  expect([...withDefaults(image, 'A,1').slice(15, 22)]).toEqual([4, 0, 3, 0, 65, 44, 49])
  expect(memory.equals(before)).toBe(true)
})
