import { expect, it } from 'vitest'
import { readDfu } from './dfufile'

/**
 * A file: of two memories, with a part each.
 *
 * @returns its bytes
 */
function file(): Uint8Array {
  const [first, second] = [0, 1].map(alternate => {
    const bytes = new Uint8Array(274 + 8 + 3)
    const view = new DataView(bytes.buffer)
    bytes.set(new TextEncoder().encode('Target'))
    bytes[6] = alternate
    view.setUint32(266, 11, true)
    view.setUint32(270, 1, true)
    view.setUint32(274, 0x08_00_40_00, true)
    view.setUint32(278, 3, true)
    bytes.set([1, 2, 3], 282)

    return bytes
  })

  return Uint8Array.of(...new TextEncoder().encode('DfuSe'), 1, 0, 0, 0, 0, 2, ...first!, ...second!)
}

it('reads what goes to the flash, and only of a whole file', () => {
  expect(readDfu(file())).toEqual([{ at: 0x08_00_40_00, data: Uint8Array.of(1, 2, 3) }])
  expect(() => readDfu(file().slice(0, 300))).toThrow('')
  expect(() => readDfu(Uint8Array.of(1))).toThrow('not a DFU file')
})
