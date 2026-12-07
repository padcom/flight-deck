// GeoTIFF files: pictures of the ground and its heights. Those with their samples side by side, not packed or packed with LZW or
// deflate, in degrees, UTM or the web maps' coordinates (not JPEG within a TIFF, nor a file over 4 GB).
import { type Position, fromUtm, toUtm } from '@flight-deck/mission'
import { inflateSync } from 'node:zlib'
import { unLzw } from './lzw'

/** A file that is not one of these. */
export class GeoTiffError extends Error {}

/** A GeoTIFF. */
export interface GeoTiff {
  /** Its width (pixels). */
  width: number
  /** Its height (pixels). */
  height: number
  /** How many samples a pixel has. */
  bands: number
  /** A sample; NaN when it is none. */
  sample(x: number, y: number, band: number): number
  /** Where a pixel's corner is. */
  placeOf(x: number, y: number): Position
  /** Which pixel a place is at: its corner is whole, its middle a half more. */
  pixelOf(place: Position): [number, number]
}

/** The tags. */
const TAG = {
  width: 256, height: 257, bits: 258, packing: 259, stripAt: 273, bands: 277, rows: 278, stripSize: 279, planar: 284,
  predictor: 317, tileWidth: 322, tileHeight: 323, tileAt: 324, tileSize: 325, format: 339, scale: 33_550, tie: 33_922,
  keys: 34_735, none: 42_113,
}

/** What unpacks, by how it is packed. */
const PACKINGS: Readonly<Record<number, (data: Buffer) => Buffer>> = {
  1: data => Buffer.from(data), 5: unLzw, 8: data => inflateSync(data), 32_946: data => inflateSync(data),
}

/** The sizes of the types a tag may have. */
const SIZES: Readonly<Record<number, number>> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 }

/** The radius of the web maps' world (m), and a degree. */
const RADIUS = 6_378_137
const RAD = Math.PI / 180

/** A grid on the ground: from and to it. */
interface Grid {
  from(x: number, y: number): Position
  to(place: Position): [number, number]
}

const DEGREES: Grid = { from: (lon, lat) => ({ lat, lon }), to: ({ lat, lon }) => [lon, lat] }
const WEB: Grid = {
  from: (x, y) => ({ lat: Math.atan(Math.sinh(y / RADIUS)) / RAD, lon: x / RADIUS / RAD }),
  to: ({ lat, lon }) => [lon * RAD * RADIUS, Math.asinh(Math.tan(lat * RAD)) * RADIUS],
}

/**
 * A UTM grid.
 *
 * @param zone the zone
 * @param north whether it is the north's
 * @returns the grid
 */
function utm(zone: number, north: boolean): Grid {
  return {
    from: (easting, northing) => fromUtm({ zone, north, easting, northing }),
    to: place => {
      const at = toUtm(place, zone)
      const offset = at.north === north ? 0 : 10_000_000 * (north ? -1 : 1)

      return [at.easting, at.northing + offset]
    },
  }
}

/** The kinds of UTM, by how their codes begin (ETRS89, NAD83, WGS 84). */
const UTMS: Readonly<Record<number, boolean>> = { 258: true, 269: true, 326: true, 327: false }

/**
 * A grid by its code.
 *
 * @param code its EPSG code
 * @returns the grid
 */
function gridOf(code: number): Grid {
  const known: Readonly<Record<number, Grid>> = { 0: DEGREES, 3857: WEB, 900913: WEB }
  const north = UTMS[Math.floor(code / 100)]
  const grid = known[code] ?? (north === undefined ? undefined : utm(code % 100, north))
  if (grid === undefined) {
    throw new GeoTiffError(`EPSG ${code}`)
  }

  return grid
}

/**
 * What reads a number of a type.
 *
 * @param type the type, as TIFF numbers them
 * @param little whether the lowest byte is first
 * @returns what reads
 */
function readerOf(type: number, little: boolean): (view: DataView, at: number) => number {
  const readers: Readonly<Record<number, (view: DataView, at: number) => number>> = {
    3: (view, at) => view.getUint16(at, little), 4: (view, at) => view.getUint32(at, little),
    8: (view, at) => view.getInt16(at, little), 9: (view, at) => view.getInt32(at, little),
    11: (view, at) => view.getFloat32(at, little), 12: (view, at) => view.getFloat64(at, little),
  }

  return readers[type] ?? ((view, at) => view.getUint8(at))
}

/** The tags of a file. */
class Tags {
  private readonly little: boolean
  private readonly entries = new Map<number, number>()
  private readonly view: DataView

  /**
   * The tags.
   *
   * @param data the file
   */
  constructor(readonly data: Buffer) {
    this.view = new DataView(data.buffer, data.byteOffset, data.length)
    this.little = data.toString('latin1', 0, 2) === 'II'

    if (data.length < 8 || this.view.getUint16(2, this.little) !== 42) {
      throw new GeoTiffError('no TIFF')
    }
    const at = this.view.getUint32(4, this.little)
    const count = this.view.getUint16(at, this.little)
    Array.from({ length: count }, (_, i) => at + 2 + 12 * i)
      .forEach(entry => this.entries.set(this.view.getUint16(entry, this.little), entry))
  }

  /**
   * The numbers of a tag.
   *
   * @param tag the tag
   * @returns the numbers (none when the file doesn't have it)
   */
  all(tag: number): number[] {
    const entry = this.entries.get(tag)
    if (entry === undefined) {
      return []
    }
    const [type, count] = [this.view.getUint16(entry + 2, this.little), this.view.getUint32(entry + 4, this.little)]
    const size = SIZES[type]!
    const at = size * count <= 4 ? entry + 8 : this.view.getUint32(entry + 8, this.little)

    return Array.from({ length: count }, (_, i) => readerOf(type, this.little)(this.view, at + size * i))
  }

  /**
   * The number of a tag.
   *
   * @param tag the tag
   * @param other what it is when the file doesn't have it
   * @returns the number
   */
  one(tag: number, other: number): number {
    const [first = other] = this.all(tag)

    return first
  }

  /**
   * What reads the samples.
   *
   * @returns it, and how many bytes a sample has
   */
  samples(): { size: number, read: (view: DataView, at: number) => number, little: boolean } {
    const bits = this.one(TAG.bits, 8)
    const types: Readonly<Record<string, number>> = { 1.8: 1, 1.16: 3, 1.32: 4, 2.16: 8, 2.32: 9, 3.32: 11, 3.64: 12 }
    const type = types[`${this.one(TAG.format, 1)}.${bits}`]
    if (type === undefined || this.one(TAG.planar, 1) !== 1) {
      throw new GeoTiffError(`${bits} bits`)
    }

    return { size: bits / 8, read: readerOf(type, this.little), little: this.little }
  }
}

/** How a block of samples is laid out. */
interface Layout {
  /** Pixels in a row. */
  width: number
  /** Samples of a pixel. */
  bands: number
  /** Bytes of a sample. */
  size: number
  /** Whether the lowest byte is first. */
  little: boolean
}

/**
 * Undoes the first predictor: each sample is how it differs from the one before in its row.
 *
 * @param data the block: changed
 * @param layout how it is laid out
 * @returns the block
 */
function sumUp(data: Buffer, layout: Layout): Buffer {
  const { width, bands, size, little } = layout
  const [row, step] = [width * bands * size, bands * size]
  const way = little ? 'LE' : 'BE'
  for (let at = 0; at + size <= data.length; at += size) {
    if (at % row >= step) {
      const mask = 2 ** (8 * size)
      const sum = (data[`readUInt${way}`](at, size) + data[`readUInt${way}`](at - step, size)) % mask
      data[`writeUInt${way}`](sum, at, size)
    }
  }

  return data
}

/**
 * Undoes the predictor of floating-point numbers: the bytes of a row are summed up, and stand highest bytes first.
 *
 * @param data the block: changed
 * @param layout how it is laid out
 * @returns the block
 */
function gather(data: Buffer, layout: Layout): Buffer {
  const { width, bands, size, little } = layout
  const [row, count] = [width * bands * size, width * bands]
  const out = Buffer.alloc(data.length)
  for (let at = 0; at < data.length; at += 1) {
    const within = at % row
    data[at] = within < bands ? data[at]! : data[at]! + data[at - bands]! & 0xff
    const byte = Math.floor(within / count)
    out[at - within + within % count * size + (little ? size - 1 - byte : byte)] = data[at]!
  }

  return out
}

/** The tags of a file's blocks, when they are tiles and when they are strips. */
const TILES = { at: TAG.tileAt, size: TAG.tileSize, width: TAG.tileWidth, height: TAG.tileHeight }
const STRIPS = { at: TAG.stripAt, size: TAG.stripSize, width: TAG.width, height: TAG.rows }

/** The blocks of a file. */
class Blocks {
  private readonly kept = new Map<number, DataView>()
  private readonly at: number[]
  private readonly sizes: number[]
  private readonly layout: Layout
  private readonly high: number
  private readonly across: number
  private readonly read: (view: DataView, at: number) => number

  /**
   * The blocks.
   *
   * @param tags the file's tags
   */
  constructor(private readonly tags: Tags) {
    const names = tags.all(TAG.tileAt).length > 0 ? TILES : STRIPS
    this.at = tags.all(names.at)
    this.sizes = tags.all(names.size)
    const full = tags.one(TAG.width, 0)
    const { size, read, little } = tags.samples()
    this.read = read
    this.layout = { width: tags.one(names.width, full), bands: tags.one(TAG.bands, 1), size, little }
    this.high = tags.one(names.height, tags.one(TAG.height, 0))
    this.across = Math.ceil(full / this.layout.width)
  }

  /**
   * A sample.
   *
   * @param x its column
   * @param y its row
   * @param band which of the pixel's
   * @returns it
   */
  sample(x: number, y: number, band: number): number {
    const { width, bands, size } = this.layout
    const block = this.block(Math.floor(y / this.high) * this.across + Math.floor(x / width))

    return this.read(block, ((y % this.high * width + x % width) * bands + band) * size)
  }

  /**
   * A block.
   *
   * @param index which
   * @returns its samples
   */
  private block(index: number): DataView {
    const known = this.kept.get(index)
    if (known !== undefined) {
      return known
    }
    const unpack = PACKINGS[this.tags.one(TAG.packing, 1)]
    if (unpack === undefined) {
      throw new GeoTiffError('packing')
    }
    const raw = unpack(this.tags.data.subarray(this.at[index], this.at[index]! + this.sizes[index]!))
    const undo = { 2: sumUp, 3: gather }[this.tags.one(TAG.predictor, 1)]
    const data = undo === undefined ? raw : undo(raw, this.layout)
    const view = new DataView(data.buffer, data.byteOffset, data.length)
    this.kept.set(index, view)

    return view
  }
}

/**
 * A key of the file's geography.
 *
 * @param tags the file's tags
 * @param key the key
 * @returns its value (0 when there is none)
 */
function keyOf(tags: Tags, key: number): number {
  const keys = tags.all(TAG.keys)
  const at = keys.findIndex((value, i) => i % 4 === 0 && i > 0 && value === key)

  return at < 0 ? 0 : keys[at + 3]!
}

/**
 * Where the pixels are.
 *
 * @param tags the file's tags
 * @returns it
 */
function placing(tags: Tags): Pick<GeoTiff, 'placeOf' | 'pixelOf'> {
  const [scale, tie] = [tags.all(TAG.scale), tags.all(TAG.tie)]
  if (scale.length < 2 || tie.length < 6) {
    throw new GeoTiffError('no place')
  }
  const grid = gridOf(keyOf(tags, 3072))
  const [wide, tall] = scale as [number, number]
  // (a pixel may be meant as the point in its middle)
  const half = keyOf(tags, 1025) === 2 ? 0.5 : 0
  const [col, row, , east, north] = tie as [number, number, number, number, number]

  return {
    placeOf: (x, y) => grid.from(east + (x - col - half) * wide, north - (y - row - half) * tall),
    pixelOf: place => {
      const [x, y] = grid.to(place)

      return [(x - east) / wide + col + half, (north - y) / tall + row + half]
    },
  }
}

/**
 * Reads a GeoTIFF.
 *
 * @param data the file
 * @returns it
 */
export function readGeoTiff(data: Uint8Array): GeoTiff {
  const tags = new Tags(Buffer.from(data.buffer, data.byteOffset, data.length))
  const blocks = new Blocks(tags)
  const text = tags.all(TAG.none).filter(Boolean)
  const none = text.length === 0 ? NaN : Number(String.fromCharCode(...text))

  return {
    width: tags.one(TAG.width, 0), height: tags.one(TAG.height, 0), bands: tags.one(TAG.bands, 1), ...placing(tags),
    sample: (x, y, band) => {
      const value = blocks.sample(x, y, band)

      return value === none ? NaN : value
    },
  }
}
