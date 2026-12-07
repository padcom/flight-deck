import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { readGeoTiff } from './geotiff'
import { groundPicture } from './groundPicture'
import { unLzw } from './lzw'
import { dtedHeights, geoTiffHeights, hgtHeights } from './ownElevation'
import { Terrain } from './terrain'

/** A tag: its number, its type and its numbers. */
type Entry = [number, 3 | 4 | 12, number[]]

/** The size of each type. */
const SIZES = { 3: 2, 4: 4, 12: 8 }

/**
 * A TIFF of one strip.
 *
 * @param strip its samples, as they are packed
 * @param entries its tags, but for where the strip is
 * @returns the file
 */
function tiffOf(strip: Buffer, entries: Entry[]): Buffer {
  const tags: Entry[] = [...entries, [273, 4, [8]], [279, 4, [strip.length]]]
  const at = 8 + strip.length
  const file = Buffer.alloc(at + 2 + 12 * tags.length + 400)
  file.write('II')
  file.writeUInt16LE(42, 2)
  file.writeUInt32LE(at, 4)
  strip.copy(file, 8)
  file.writeUInt16LE(tags.length, at)
  let more = at + 2 + 12 * tags.length
  tags.forEach(([tag, type, values], i) => {
    const entry = at + 2 + 12 * i
    const long = values.length * SIZES[type] > 4
    file.writeUInt16LE(tag, entry)
    file.writeUInt16LE(type, entry + 2)
    file.writeUInt32LE(values.length, entry + 4)
    const from = long ? more : entry + 8
    const write = { 3: 'writeUInt16LE', 4: 'writeUInt32LE', 12: 'writeDoubleLE' } as const
    values.forEach((value, n) => file[write[type]](value, from + n * SIZES[type]))

    if (long) {
      file.writeUInt32LE(more, entry + 8)
      more += values.length * SIZES[type]
    }
  })

  return file
}

const shape = (width: number, height: number): Entry[] => [[256, 4, [width]], [257, 4, [height]], [278, 4, [height]]]
// (at 21° east, 52° north, a pixel a tenth of a degree)
const placed = (keys: number[] = []): Entry[] => [
  [33_550, 12, [0.1, 0.1, 0]], [33_922, 12, [0, 0, 0, 21, 52, 0]], [34_735, 3, [1, 1, 0, keys.length / 4, ...keys]],
]
/** Two by two heights. */
const HEIGHTS = tiffOf(Buffer.from(new Int16Array([100, 200, 300, 400]).buffer), [
  ...shape(2, 2), [258, 3, [16]], [339, 3, [2]], ...placed(),
])

it('knows the heights of a GeoTIFF', () => {
  const heights = geoTiffHeights(HEIGHTS)
  expect(heights({ lat: 51.95, lon: 21.05 })).toBeCloseTo(100)
  expect(heights({ lat: 51.9, lon: 21.1 })).toBeCloseTo(250)
  expect(heights({ lat: 53, lon: 21.1 })).toBeNull()
})

it('reads packed samples with their predictors', () => {
  const steps = Buffer.from([10, 5, 5, 1, 1, 1])
  const packed = tiffOf(deflateSync(steps), [...shape(3, 2), [259, 3, [8]], [317, 3, [2]], ...placed()])
  const tiff = readGeoTiff(packed)
  expect([0, 1, 2].map(x => tiff.sample(x, 0, 0))).toEqual([10, 15, 20])
  expect([0, 1, 2].map(x => tiff.sample(x, 1, 0))).toEqual([1, 2, 3])
  // 1.5 and 2.5 (0x3fc00000, 0x40200000): the highest bytes first, each as it differs from the one before
  const bytes = [0x3f, 0x40, 0xc0, 0x20, 0, 0, 0, 0]
  const apart = Buffer.from(bytes.map((byte, i) => byte - (bytes[i - 1] ?? 0) & 0xff))
  const floats = readGeoTiff(tiffOf(apart, [...shape(2, 1), [258, 3, [32]], [339, 3, [3]], [317, 3, [3]], ...placed()]))
  expect([floats.sample(0, 0, 0), floats.sample(1, 0, 0)]).toEqual([1.5, 2.5])
})

it('unpacks LZW', () => {
  // TIFF's own example: 7 7 7 8 8 7 7 6 6 as the codes 256 7 258 8 8 258 6 6 257
  const codes = [256, 7, 258, 8, 8, 258, 6, 6, 257]
  const bits = codes.map(code => code.toString(2).padStart(9, '0')).join('').padEnd(88, '0')
  const data = Uint8Array.from({ length: 11 }, (_, i) => parseInt(bits.slice(8 * i, 8 * i + 8), 2))
  expect([...unLzw(data)]).toEqual([7, 7, 7, 8, 8, 7, 7, 6, 6])
  expect(() => unLzw(new Uint8Array([255, 255, 255]))).toThrow()
})

it('makes a picture of one, where its corners are', () => {
  const utm = [[33_550, 12, [10, 10, 0]],
    [33_922, 12, [0, 0, 0, 500_000, 5_761_038, 0]],
    [34_735, 3, [1, 1, 0, 1, 3072, 0, 1, 32_634]]] as Entry[]
  const picture = groundPicture(tiffOf(Buffer.from([1, 2, 3, 4, 5, 6]), [...shape(2, 1), [277, 3, [3]], ...utm]))!
  expect(picture).toMatchObject({ width: 2, height: 1 })
  expect([...picture.pixels]).toEqual([1, 2, 3, 255, 4, 5, 6, 255])
  expect(picture.corners[0]!.lat).toBeCloseTo(52, 3)
  expect(picture.corners[0]!.lon).toBeCloseTo(21, 6)
  expect(groundPicture(tiffOf(Buffer.from([9]), [...shape(1, 1), ...placed([3072, 0, 1, 2180])]))).toBeNull()
  expect(groundPicture(new Uint8Array(20))).toBeNull()
  expect([...groundPicture(tiffOf(Buffer.from([9]), [...shape(1, 1), ...placed()]))!.pixels]).toEqual([9, 9, 9, 255])
})

it('knows the heights of DTED and SRTM files', () => {
  const dted = Buffer.alloc(3428 + 2 * (8 + 4 + 4))
  dted.write('UHL10210000E0520000N18001800')
  dted.write('00020002', 47)
  dted.writeUInt16BE(100, 3428 + 8)
  dted.writeUInt16BE(0x8000 + 50, 3428 + 10)
  dted.writeUInt16BE(0xffff, 3428 + 16 + 8)
  const heights = dtedHeights(dted)
  const places = [{ lat: 52, lon: 21 }, { lat: 52.05, lon: 21 }, { lat: 52, lon: 21.05 }]
  expect(places.map(heights).map(height => height && Math.round(height))).toEqual([100, -50, null])
  expect(() => dtedHeights(new Uint8Array(100))).toThrow()
  const square = Buffer.alloc(18)
  square.writeInt16BE(70, 12)
  expect(hgtHeights(square, 'n52e021.hgt')({ lat: 52, lon: 21 })).toBe(70)
  expect(hgtHeights(square, 'n52e021.hgt')({ lat: 53, lon: 21 })).toBeNull()
})

it("takes the user's own heights before the server's", async () => {
  const folder = await mkdtemp(join(tmpdir(), 'heights-'))
  await writeFile(join(folder, 'a.tif'), HEIGHTS)
  await writeFile(join(folder, 'b.tif'), 'not one')
  await writeFile(join(folder, 'c.txt'), 'something else')
  const terrain = new Terrain({ cacheDir: null, userAgent: 'x', fetch: () => Promise.reject(new Error('offline')) })
  const places = [{ lat: 51.95, lon: 21.05 }, { lat: 10, lon: 10 }]
  terrain.use(folder)
  expect((await terrain.heights(places)).map(height => height && Math.round(height))).toEqual([100, null])
  terrain.use('/no/such/folder')
  expect(await terrain.heights(places)).toEqual([null, null])
  await rm(folder, { recursive: true })
})
