// What a JPEG picture says of itself (Exif): when it was taken, and, in a copy, where. What else it says stays as it is, byte for
// byte: a new first directory and the GPS's are put after it, so nothing that points into it (as cameras' own notes do) is moved.
import type { LogPlace } from '@flight-deck/contract'

/** A picture that can't be given a place. */
export class PictureError extends Error {}

/** A stretch of bytes. */
interface Stretch { from: number, to: number }

/** The markers of a JPEG that matter: its own data begin (SOS), and what Exif is in (APP1). */
const SOS = 0xDA
const APP1 = 0xE1

/** What Exif begins with: 'Exif' and two zeros. */
const EXIF = [0x45, 0x78, 0x69, 0x66, 0, 0]

/** The least an Exif holds: little-endian, and a first directory with nothing in it. */
const EMPTY = Uint8Array.of(0x49, 0x49, 42, 0, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0)

/** The longest a segment can be. */
const LONGEST = 0xFF_FF

/** The entries: the place's directory, Exif's directory, when the picture was taken, and the fraction of the second. */
const GPS = 0x88_25
const DETAILS = 0x87_69
const TAKEN = 0x90_03
const FRACTION = 0x92_91

/** The entries of the camera: its lens, the same for a picture 36 mm wide, the picture's size, and how fine the sensor is. */
const FOCAL = 0x92_0A
const FOCAL_35 = 0xA4_05
const [WIDTH, HEIGHT] = [0xA0_02, 0xA0_03]
const [FINE_X, FINE_Y, FINE_UNIT] = [0xA2_0E, 0xA2_0F, 0xA2_10]

/** The units of how fine the sensor is (mm). */
const UNITS: Readonly<Record<number, number>> = { 2: 25.4, 3: 10, 4: 1 }

/** The diagonal of a picture 36 mm wide and 24 mm high (mm). */
const DIAGONAL_35 = Math.hypot(36, 24)

/** The types of values: their numbers in Exif. */
const [BYTE, ASCII, LONG, RATIONAL] = [1, 2, 4, 5]

/** The bytes of an entry. */
const ENTRY = 12

/**
 * The segments of a JPEG before its picture.
 *
 * @param bytes the JPEG
 * @yields {Stretch} each marker, and where it is
 */
function* segmentsOf(bytes: Uint8Array): Generator<Stretch & { marker: number }> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  if (view.getUint16(0) !== 0xFF_D8) {
    throw new PictureError('not a JPEG')
  }

  for (let from = 2; view.getUint16(from) !== (0xFF_00 | SOS);) {
    const to = from + 2 + view.getUint16(from + 2)
    yield { marker: view.getUint8(from + 1), from, to }
    from = to
  }
}

/**
 * Where a JPEG's Exif is.
 *
 * @param bytes the JPEG
 * @returns its segment, or null when there is none
 */
function exifOf(bytes: Uint8Array): Stretch | null {
  for (const { marker, from, to } of segmentsOf(bytes)) {
    if (marker === APP1 && EXIF.every((byte, i) => bytes[from + 4 + i] === byte)) {
      return { from, to }
    }
  }

  return null
}

/** What an Exif holds. */
class Tiff {
  readonly view: DataView
  readonly little: boolean

  /**
   * An Exif.
   *
   * @param bytes its bytes
   */
  constructor(readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
    this.little = this.view.getUint16(0) === 0x49_49
  }

  /**
   * The number of two bytes.
   *
   * @param at where
   * @returns the number
   */
  short(at: number): number {
    return this.view.getUint16(at, this.little)
  }

  /**
   * The number of four bytes.
   *
   * @param at where
   * @returns the number
   */
  long(at: number): number {
    return this.view.getUint32(at, this.little)
  }

  /**
   * The entries of a directory.
   *
   * @param at where it is
   * @returns where each is, by its number
   */
  entries(at: number): Map<number, number> {
    return new Map(Array.from({ length: this.short(at) }, (_, i) => at + 2 + i * ENTRY).map(entry => [this.short(entry), entry]))
  }

  /**
   * The text of an entry.
   *
   * @param entry where the entry is
   * @returns the text
   */
  text(entry: number): string {
    const length = this.long(entry + 4)
    const from = length <= 4 ? entry + 8 : this.long(entry + 8)

    return new TextDecoder('latin1').decode(this.bytes.subarray(from, from + length)).replace(/\0.*$/u, '')
  }
}

/**
 * The number an entry holds.
 *
 * @param tiff the Exif
 * @param entry where the entry is (nothing: there is none)
 * @returns the number; 0 for none
 */
function numberIn(tiff: Tiff, entry: number | undefined): number {
  if (entry === undefined) {
    return 0
  }
  const at = tiff.long(entry + 8)
  const reads: Record<number, () => number> = {
    3: () => tiff.short(entry + 8), [LONG]: () => at, [RATIONAL]: () => tiff.long(at) / Math.max(1, tiff.long(at + 4)),
  }

  return reads[tiff.short(entry + 2)]?.() ?? 0
}

/** What a picture says of its camera (mm, and pixels across); 0 for what it doesn't say. */
export interface PictureCamera {
  /** The lens. */
  focal: number
  /** The sensor's width. */
  sensorWidth: number
  /** The sensor's height. */
  sensorHeight: number
  /** How many pixels wide the picture is. */
  pixels: number
}

/**
 * How large a pixel of the sensor is: as the picture says, or by what its lens is like.
 *
 * @param read reads an entry
 * @returns its width and its height (mm); 0 when that can't be said
 */
function pixelOf(read: (tag: number) => number): [number, number] {
  const unit = UNITS[read(FINE_UNIT)] ?? 25.4
  const [x, y] = [read(FINE_X), read(FINE_Y)]
  const alike = read(FOCAL_35) * Math.hypot(read(WIDTH), read(HEIGHT))
  const guess = alike > 0 ? DIAGONAL_35 * read(FOCAL) / alike : 0

  return Math.min(x, y) > 0 ? [unit / x, unit / y] : [guess, guess]
}

/**
 * What an Exif says of the camera.
 *
 * @param tiff the Exif
 * @returns the camera
 */
function cameraIn(tiff: Tiff): PictureCamera {
  const details = tiff.entries(tiff.long(4)).get(DETAILS)
  const entries = details === undefined ? new Map<number, number>() : tiff.entries(tiff.long(details + 8))
  const read = (tag: number): number => numberIn(tiff, entries.get(tag))
  const [x, y] = pixelOf(read)

  return { focal: read(FOCAL), sensorWidth: read(WIDTH) * x, sensorHeight: read(HEIGHT) * y, pixels: read(WIDTH) }
}

/**
 * When a picture was taken, as an Exif says.
 *
 * @param tiff the Exif
 * @returns seconds since 1970 by the camera's clock, or null when it does not say
 */
function timeIn(tiff: Tiff): number | null {
  const details = tiff.entries(tiff.long(4)).get(DETAILS)
  const entries = details === undefined ? new Map<number, number>() : tiff.entries(tiff.long(details + 8))
  const [taken, fraction] = [TAKEN, FRACTION].map(tag => (entries.has(tag) ? tiff.text(entries.get(tag)!) : ''))
  const at = Date.parse(`${taken!.slice(0, 10).replaceAll(':', '-')}T${taken!.slice(11, 19)}Z`) / 1000

  return Number.isNaN(at) ? null : at + (Number(`0.${fraction!.trim()}`) || 0)
}

/**
 * Does something with a picture's bytes, which may make no sense.
 *
 * @param work what is done
 * @returns what comes of it
 */
function sound<T>(work: () => T): T {
  try {
    return work()
  } catch (error) {
    throw error instanceof RangeError ? new PictureError('not understood') : error
  }
}

/**
 * Reads something of a picture's Exif.
 *
 * @param bytes the picture, or its beginning
 * @param read what is read
 * @returns it, or null when there is no Exif that is understood
 */
function readExif<T>(bytes: Uint8Array, read: (tiff: Tiff) => T): T | null {
  try {
    return sound(() => {
      const exif = exifOf(bytes)

      return exif === null ? null : read(new Tiff(bytes.subarray(exif.from + 10, exif.to)))
    })
  } catch (error) {
    if (error instanceof PictureError) {
      return null
    }
    throw error
  }
}

/**
 * When a picture was taken.
 *
 * @param bytes the picture, or its beginning
 * @returns seconds since 1970 by the camera's clock, or null when it does not say
 */
export function takenAt(bytes: Uint8Array): number | null {
  return readExif(bytes, timeIn)
}

/**
 * What a picture says of its camera.
 *
 * @param bytes the picture, or its beginning
 * @returns the camera, or null when it says nothing
 */
export function cameraOfPicture(bytes: Uint8Array): PictureCamera | null {
  const camera = readExif(bytes, cameraIn)

  return camera !== null && Math.max(...Object.values(camera)) > 0 ? camera : null
}

/** A value of the place's directory. */
interface Value {
  tag: number
  type: number
  count: number
  /** Bytes in the entry itself, or the fractions after the directory. */
  holds: number[] | [number, number][]
}

/**
 * An angle as Exif has it: degrees, minutes and millionths of a second, as fractions.
 *
 * @param angle the angle (degrees)
 * @returns the fractions
 */
function angleOf(angle: number): [number, number][] {
  const all = Math.round(Math.abs(angle) * 3600e6)

  return [[Math.floor(all / 3600e6), 1], [Math.floor(all / 60e6) % 60, 1], [all % 60e6, 1e6]]
}

/**
 * What the place's directory says.
 *
 * @param place the place
 * @returns its values
 */
function valuesOf(place: LogPlace): Value[] {
  const letter = (text: string): number[] => [text.codePointAt(0)!, 0, 0, 0]

  return [
    { tag: 0, type: BYTE!, count: 4, holds: [2, 3, 0, 0] },
    { tag: 1, type: ASCII!, count: 2, holds: letter(place.lat < 0 ? 'S' : 'N') },
    { tag: 2, type: RATIONAL!, count: 3, holds: angleOf(place.lat) },
    { tag: 3, type: ASCII!, count: 2, holds: letter(place.lon < 0 ? 'W' : 'E') },
    { tag: 4, type: RATIONAL!, count: 3, holds: angleOf(place.lon) },
    { tag: 5, type: BYTE!, count: 1, holds: [Number(place.alt < 0), 0, 0, 0] },
    { tag: 6, type: RATIONAL!, count: 1, holds: [[Math.round(Math.abs(place.alt) * 1000), 1000]] },
  ]
}

/** Writes bytes one after the other. */
class Writer {
  readonly bytes: number[] = []

  /**
   * A writer.
   *
   * @param little whether the least byte of a number comes first
   */
  constructor(private readonly little: boolean) {}

  /**
   * Writes a number.
   *
   * @param value the number
   * @param size its bytes
   */
  number(value: number, size: 2 | 4): void {
    const all = Array.from({ length: size }, (_, i) => Math.floor(value / 256 ** i) & 255)
    this.bytes.push(...this.little ? all : all.reverse())
  }

  /**
   * Writes the head of an entry.
   *
   * @param tag its number
   * @param type the type of its values
   * @param count how many
   */
  entry(tag: number, type: number, count: number): void {
    this.number(tag, 2)
    this.number(type, 2)
    this.number(count, 4)
  }
}

/**
 * The place's directory.
 *
 * @param place the place
 * @param at where in the Exif it will be
 * @param little how numbers are written
 * @returns its bytes
 */
function directory(place: LogPlace, at: number, little: boolean): number[] {
  const values = valuesOf(place)
  const writer = new Writer(little)
  const after = new Writer(little)
  const end = at + 2 + values.length * ENTRY + 4
  writer.number(values.length, 2)

  for (const { tag, type, count, holds } of values) {
    writer.entry(tag, type, count)

    if (type === RATIONAL) {
      writer.number(end + after.bytes.length, 4)
      holds.flat().forEach(number => after.number(number, 4))
    } else {
      writer.bytes.push(...holds as number[])
    }
  }
  writer.number(0, 4)

  return [...writer.bytes, ...after.bytes]
}

/**
 * An Exif that says where.
 *
 * @param bytes the Exif
 * @param place the place
 * @returns its bytes
 */
function placed(bytes: Uint8Array, place: LogPlace): Uint8Array {
  const tiff = new Tiff(bytes.length % 2 === 0 ? bytes : Uint8Array.of(...bytes, 0))
  const first = tiff.long(4)
  const kept = [...tiff.entries(first)].filter(([tag]) => tag !== GPS)
  const at = tiff.bytes.length
  const writer = new Writer(tiff.little)
  const before = kept.filter(([tag]) => tag < GPS).length
  const copy = (entries: typeof kept): void => entries.forEach(([, entry]) => (
    writer.bytes.push(...tiff.bytes.subarray(entry, entry + ENTRY))))
  writer.number(kept.length + 1, 2)
  copy(kept.slice(0, before))
  writer.entry(GPS, LONG!, 1)
  writer.number(at + 2 + (kept.length + 1) * ENTRY + 4, 4)
  copy(kept.slice(before))
  // The directory after it (the thumbnail's).
  writer.number(tiff.long(first + 2 + tiff.short(first) * ENTRY), 4)
  const all = Uint8Array.from([...tiff.bytes, ...writer.bytes, ...directory(place, at + writer.bytes.length, tiff.little)])
  new DataView(all.buffer).setUint32(4, at, tiff.little)

  return all
}

/**
 * A copy of a picture that says where it was taken.
 *
 * @param bytes the picture
 * @param place where
 * @returns the copy
 */
export function withPlace(bytes: Uint8Array, place: LogPlace): Uint8Array {
  return sound(() => {
    const exif = exifOf(bytes)
    const said = placed(exif === null ? EMPTY : bytes.subarray(exif.from + 10, exif.to), place)
    const length = 2 + EXIF.length + said.length
    if (length > LONGEST) {
      throw new PictureError('no room')
    }
    const { from, to } = exif ?? { from: 2, to: 2 }
    const all = new Uint8Array(bytes.length - (to - from) + 2 + length)
    all.set(bytes.subarray(0, from))
    all.set([0xFF, APP1, length >> 8, length & 255, ...EXIF], from)
    all.set(said, from + 10)
    all.set(bytes.subarray(to), from + 2 + length)

    return all
  })
}
