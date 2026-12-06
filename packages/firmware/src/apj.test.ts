import { expect, it } from 'vitest'
import { readApj } from './apj'

const FILE = {
  magic: 'APJFWv1', board_id: 140, image: 'x', image_size: 3, extf_image_size: 0, summary: 'Cube', git_identity: 'd9c',
}

/**
 * Unpacks any image to three bytes.
 *
 * @returns the bytes
 */
const unpack = (): Uint8Array => Uint8Array.of(1, 2, 3)

it('reads a firmware file, its image in whole words', () => {
  expect(readApj(JSON.stringify(FILE), unpack)).toEqual({
    boardId: 140, summary: 'Cube', git: 'd9c', image: Uint8Array.of(1, 2, 3, 0xFF),
  })
})

it.each([
  ['notFirmware', 'no JSON'],
  ['notFirmware', 'null'],
  ['notFirmware', JSON.stringify({ ...FILE, magic: 'PX4FWv1' })],
  ['damaged', JSON.stringify({ ...FILE, image_size: 4 })],
  ['externalFlash', JSON.stringify({ ...FILE, extf_image_size: 10 })],
])('refuses a file: %s', (fault, text) => {
  expect(() => readApj(text, unpack)).toThrow(expect.objectContaining({ fault }))
})

it('refuses an image that does not unpack', () => {
  const broken = (): Uint8Array => {
    throw new Error('zlib')
  }
  expect(() => readApj(JSON.stringify(FILE), broken)).toThrow(expect.objectContaining({ fault: 'damaged' }))
})
