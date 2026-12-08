// ArduPilot's files of the ground's heights.
import { expect, it } from 'vitest'
import { makeTerrain } from './terrainFile'

const flat = (height: (lat: number) => number | null) => ({
  heights: (places: readonly { lat: number }[]) => Promise.resolve(places.map(({ lat }) => height(lat))),
})
const BOX = { south: 52.2, north: 52.21, west: 21, east: 21.01 }

it('writes blocks where ArduPilot looks for them', async () => {
  const [file] = (await makeTerrain(BOX, 100, flat(() => 123.4)))!
  expect(file!.name).toBe('N52E021.DAT')
  // (as terrain.ardupilot.org has them: 26 blocks in a row of this square, of which the area is in the tenth)
  const [piece] = file!.pieces
  const b = Buffer.from(piece!.data)
  expect([piece!.at / 2048, b.readUInt16LE(1814), b.readUInt16LE(1816)]).toEqual([9 * 26, 9, 0])
  expect([b.readInt32LE(8), b.readInt32LE(12)]).toEqual([521_940_372, 210_000_000])
  expect([b.readBigUInt64LE(0), b.readUInt16LE(18), b.readUInt16LE(20)]).toEqual([(1n << 56n) - 1n, 1, 100])
  expect([b.readInt16LE(22), b.readInt16LE(1812), b.readInt16LE(1818), b.readInt8(1820), b.readUInt8(1821)])
    .toEqual([123, 123, 21, 52, 1])
})

it('leaves out what is not known, and files nothing is known of', async () => {
  const [file] = (await makeTerrain(BOX, 100, flat(lat => (lat > 52.2 ? 0 : null))))!
  // (the parts of the block's rows that are wholly north of there)
  expect(Buffer.from(file!.pieces[0]!.data).readBigUInt64LE(0)).toBe(((1n << 56n) - 1n) >> 16n << 16n)
  expect(await makeTerrain(BOX, 100, flat(() => null))).toEqual([])
})

it('makes a file of each square, south and west too, and not too many blocks', async () => {
  const files = (await makeTerrain({ south: -0.01, north: 0.01, west: -0.01, east: 0.01 }, 50, flat(() => 5)))!
  expect(files.map(({ name }) => name)).toEqual(['S01W001.DAT', 'S01E000.DAT', 'N00W001.DAT', 'N00E000.DAT'])
  expect(await makeTerrain({ ...BOX, north: 52.99, east: 21.99 }, 5, flat(() => 1))).toBeNull()
  expect(await makeTerrain({ south: -80, north: 80, west: -170, east: 170 }, 100, flat(() => 1))).toBeNull()
})
