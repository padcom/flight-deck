// What a picture says of itself.
import { expect, it } from 'vitest'
import { PictureError, cameraOfPicture, takenAt, withPlace } from './exif'

const PLACE = { lat: -33.856_789_123, lon: 151.215_3, alt: -12.345, attitude: null }
const PICTURE = [0xFF, 0xDA, 0, 4, 9, 9, 1, 2, 3, 0xFF, 0xD9]
const text = (words: string): number[] => [...new TextEncoder().encode(words)]
const short = (n: number): number[] => [n >> 8, n & 255]
const long = (n: number): number[] => [...short(n >>> 16), ...short(n & 0xFF_FF)]

/**
 * A big-endian Exif with a maker, when it was taken, and a thumbnail's directory.
 *
 * @returns its bytes
 */
function exif(): number[] {
  const entry = (tag: number, type: number, count: number, value: number[]): number[] => (
    [...short(tag), ...short(type), ...long(count), ...value])

  return [
    ...text('MM'),
    0,
    42,
    ...long(8),
    ...short(2),
    ...entry(0x01_0F, 2, 4, [...text('Abc'), 0]),
    ...entry(0x87_69, 4, 1, long(38)),
    ...long(88),
    // at 38: when it was taken (at 68), and the fraction
    ...short(2),
    ...entry(0x90_03, 2, 20, long(68)),
    ...entry(0x92_91, 2, 3, [...text('25'), 0, 0]),
    ...long(0),
    ...text('2026:12:07 10:20:30'),
    0,
    // at 88: the thumbnail's directory, with nothing in it
    ...short(0),
    ...long(0),
  ]
}

/**
 * A JPEG.
 *
 * @param said its Exif
 * @returns its bytes
 */
function jpeg(said: number[] | null): Uint8Array {
  const segment = said === null ? [] : [0xFF, 0xE1, ...short(said.length + 8), ...text('Exif'), 0, 0, ...said]

  return Uint8Array.from([0xFF, 0xD8, 0xFF, 0xE0, 0, 4, 7, 7, ...segment, ...PICTURE])
}

/**
 * Where a picture says it was taken, as Exif is read.
 *
 * @param bytes the picture
 * @returns the fractions and letters, and the numbers of the first directory's entries
 */
function read(bytes: Uint8Array) {
  const start = Buffer.from(bytes).indexOf('Exif') + 6
  const view = new DataView(bytes.slice(start).buffer)
  const little = view.getUint8(0) === 0x49
  const [two, four] = [(at: number) => view.getUint16(at, little), (at: number) => view.getUint32(at, little)]
  const entries = (at: number) => Array.from({ length: two(at) }, (_, i) => at + 2 + i * 12)
  const first = entries(four(4))
  const gps = entries(four(first.find(at => two(at) === 0x88_25)! + 8))
  const fractions = (tag: number): number[] => {
    const at = gps.find(one => two(one) === tag)!

    return Array.from({ length: four(at + 4) }, (_, i) => four(four(at + 8) + i * 8) / four(four(at + 8) + i * 8 + 4))
  }
  const byte = (tag: number): number => view.getUint8(gps.find(one => two(one) === tag)! + 8)
  const next = four(four(4) + 2 + first.length * 12)

  return {
    tags: first.map(at => two(at)), next, lat: fractions(2), lon: fractions(4), alt: fractions(6), refs: [1, 3, 5].map(byte),
  }
}

it.each([null, exif()])('gives a copy a place, and leaves the rest as it was', said => {
  const before = jpeg(said)
  // given twice, the last counts
  const bytes = withPlace(withPlace(before, { ...PLACE, lat: 1 }), PLACE)
  const { lat: [d, m, s], lon, alt, refs, tags, next } = read(bytes)
  expect(d! + m! / 60 + s! / 3600).toBeCloseTo(33.856_789_123, 8)
  expect(lon[0]! + lon[1]! / 60 + lon[2]! / 3600).toBeCloseTo(151.2153, 8)
  expect([alt[0], refs]).toEqual([12.345, ['S'.codePointAt(0), 'E'.codePointAt(0), 1]])
  expect([tags, next]).toEqual(said === null ? [[0x88_25], 0] : [[0x01_0F, 0x87_69, 0x88_25], 88])
  expect([...bytes.slice(-PICTURE.length)]).toEqual(PICTURE)
  expect(takenAt(bytes)).toBe(takenAt(before))
})

it('reads when a picture was taken', () => {
  expect(takenAt(jpeg(exif()))).toBe(Date.UTC(2026, 11, 7, 10, 20, 30) / 1000 + 0.25)
  expect([jpeg(null), Uint8Array.of(1, 2, 3), jpeg(exif().slice(0, 30))].map(bytes => takenAt(bytes))).toEqual([null, null, null])
})

it('refuses what is no picture, or has no room', () => {
  expect(() => withPlace(Uint8Array.of(0x89, 0x50, 0x4E, 0x47), PLACE)).toThrow(PictureError)
  expect(() => withPlace(Uint8Array.of(0xFF, 0xD8), PLACE)).toThrow(PictureError)
  const full = [...exif(), ...Array.from({ length: 65_400 }, () => 0)]
  expect(() => withPlace(jpeg(full), PLACE)).toThrow('no room')
})

/**
 * A picture that says something of its camera.
 *
 * @param entries the entries of Exif's directory
 * @returns the picture
 */
const said = (entries: number[][]): Uint8Array => jpeg([
  ...text('MM'),
  0,
  42,
  ...long(8),
  ...short(1),
  ...short(0x87_69),
  ...short(4),
  ...long(1),
  ...long(26),
  ...long(0),
  ...short(entries.length),
  ...entries.flat(),
  ...long(0),
  ...long(88),
  ...long(10),
  ...long(10_000),
  ...long(1),
])

it("reads the camera's lens and sensor", () => {
  const at = 26 + 2 + 5 * 12 + 4
  const lens = [...short(0x92_0A), ...short(5), ...long(1), ...long(at)]
  const size = [[0xA0_02, 4000], [0xA0_03, 3000]].map(([tag, n]) => [...short(tag!), ...short(4), ...long(1), ...long(n!)])
  const alike = [...short(0xA4_05), ...short(3), ...long(1), ...short(24), 0, 0]
  const unit = [...short(0xA2_10), ...short(3), ...long(1), ...short(3), 0, 0]
  const camera = cameraOfPicture(said([lens, ...size, alike, unit]))!
  expect(camera).toMatchObject({ focal: 8.8, pixels: 4000 })
  expect(camera.sensorWidth).toBeCloseTo(12.7, 1)
  const fine = [0xA2_0E, 0xA2_0F].map(tag => [...short(tag), ...short(5), ...long(1), ...long(at + 8)])
  // (10 000 pixels a centimetre: the sensor is 4 mm wide)
  expect(cameraOfPicture(said([...size, ...fine, unit]))).toMatchObject({ sensorWidth: 4, sensorHeight: 3 })
  expect(cameraOfPicture(jpeg(null))).toBeNull()
})
