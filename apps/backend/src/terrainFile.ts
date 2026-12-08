// Makes ArduPilot's files of the ground's heights, for the card of a vehicle (Mission Planner's Terrain Maker), as close as is
// asked. A file is of a square of a degree; its blocks are where ArduPilot looks for them, and those that are far from the area
// are left out: ArduPilot takes a block of zeros for one it doesn't have.
import type { EarthBox, TerrainFile } from '@flight-deck/contract'
import { setImmediate } from 'node:timers/promises'
import { type Place, squareOf } from './srtm'

/** A block's heights going north and east, and how many of them go on to the next block. */
const [ROWS, COLUMNS, NORTH, EAST] = [28, 32, 24, 28]

/** The heights along the side of the parts a block is known in, and how many of them are side by side. */
const [SIDE, ACROSS] = [4, 8]

/** How large a block is, where its heights begin, where those end, and how much of it is summed up. */
const [SIZE, HEIGHTS, AFTER, SUMMED] = [2048, 22, 1814, 1821]

/** The format's version, and the least minor one that ArduPilot doesn't warn of. */
const [VERSION, MINOR] = [1, 1]

/** Metres in 1e-7 of a degree of latitude, as ArduPilot has it. */
const METRES = 0.011131884502145034

/** A degree (1e-7). */
const DEGREE = 10_000_000

/** The most blocks that are made at once. */
const MOST = 20_000

/** What knows the heights. */
export interface Known {
  /** How high the ground is at places (m; null: not known). */
  heights(places: readonly Place[]): Promise<(number | null)[]>
}

/** A block: its square's corner and its own (1e-7 degrees), and which of the square it is. */
interface Block extends Place {
  base: Place
  x: number
  y: number
}

/**
 * How much shorter a degree of longitude is than one of latitude.
 *
 * @param lat where (1e-7 degrees)
 * @returns the share
 */
function scale(lat: number): number {
  return Math.max(0.01, Math.cos(lat * 1e-7 * Math.PI / 180))
}

/**
 * A place some way from another, in whole 1e-7 degrees as ArduPilot counts them.
 *
 * @param from the place
 * @param north how far north (m)
 * @param east how far east (m)
 * @returns the place
 */
function offset(from: Place, north: number, east: number): Place {
  const lat = Math.trunc(north / METRES)

  return { lat: from.lat + lat, lon: from.lon + Math.trunc(east / METRES / scale(from.lat + Math.trunc(lat / 2))) }
}

/**
 * How many blocks are side by side in a square.
 *
 * @param base its corner
 * @param spacing how far apart the heights are (m)
 * @returns how many
 */
function strideOf(base: Place, spacing: number): number {
  const wide = DEGREE + offset(base, 0, 2 * spacing * COLUMNS).lon - base.lon

  return Math.floor(wide * METRES * scale(base.lat) / (spacing * EAST))
}

/**
 * The whole numbers of a range.
 *
 * @param from the first
 * @param to the last
 * @returns them
 */
function range(from: number, to: number): number[] {
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i)
}

/**
 * The blocks of a square that are in an area, row by row.
 *
 * @param base the square's corner
 * @param box the area (degrees)
 * @param spacing how far apart the heights are (m)
 * @returns the rows
 */
function rowsOf(base: Place, box: EarthBox, spacing: number): Block[][] {
  const [south, north] = [Math.max(base.lat, box.south * DEGREE), Math.min(base.lat + DEGREE - 1, box.north * DEGREE)]
  const [west, east] = [Math.max(base.lon, box.west * DEGREE), Math.min(base.lon + DEGREE - 1, box.east * DEGREE)]
  const row = (lat: number): number => Math.floor((lat - base.lat) * METRES / (spacing * NORTH))
  // (a block's place among those of its row is by the latitude of what is looked for)
  const column = (lon: number): number[] => [south, north].map(lat => (
    Math.floor((lon - base.lon) * METRES * scale((lat + base.lat) / 2) / (spacing * EAST))
  ))
  const columns = range(Math.min(...column(west)), Math.min(strideOf(base, spacing) - 1, Math.max(...column(east))))

  return range(row(south), row(north)).map(x => columns.map(y => (
    { base, x, y, ...offset(base, x * NORTH * spacing, y * EAST * spacing) }
  )))
}

/** The sums of CRC-16/XMODEM, by byte. */
const SUMS = range(0, 255).map(byte => range(1, 8).reduce(sum => (sum << 1 ^ (sum & 0x8000 ? 0x1021 : 0)) & 0xffff, byte << 8))

/**
 * The checksum of a block.
 *
 * @param data the block
 * @returns the sum
 */
function sumOf(data: Uint8Array): number {
  return data.reduce((sum, byte) => (sum << 8 ^ SUMS[sum >> 8 ^ byte]!) & 0xffff, 0)
}

/**
 * The parts of a block whose heights are all known.
 *
 * @param heights the block's heights
 * @returns a bit for each
 */
function knownParts(heights: readonly (number | null)[]): bigint {
  const missing = new Set(heights.flatMap((height, i) => (
    height === null ? [Math.floor(i / COLUMNS / SIDE) * ACROSS + Math.floor(i % COLUMNS / SIDE)] : []
  )))

  return range(0, ROWS / SIDE * ACROSS - 1).reduce((bits, bit) => (missing.has(bit) ? bits : bits | 1n << BigInt(bit)), 0n)
}

/**
 * Writes a block.
 *
 * @param block the block
 * @param heights its heights
 * @param spacing how far apart they are (m)
 * @returns its bytes
 */
function bytesOf(block: Block, heights: readonly (number | null)[], spacing: number): Buffer {
  const b = Buffer.alloc(SIZE)
  b.writeBigUInt64LE(knownParts(heights), 0)
  b.writeInt32LE(block.lat, 8)
  b.writeInt32LE(block.lon, 12)
  b.writeUInt16LE(VERSION, 18)
  b.writeUInt16LE(spacing, 20)
  heights.forEach((height, i) => b.writeInt16LE(Math.round(height ?? 0), HEIGHTS + 2 * i))
  b.writeUInt16LE(block.x, AFTER)
  b.writeUInt16LE(block.y, AFTER + 2)
  b.writeInt16LE(block.base.lon / DEGREE, AFTER + 4)
  b.writeInt8(block.base.lat / DEGREE, AFTER + 6)
  b.writeUInt16LE(sumOf(b.subarray(0, SUMMED)), 16)
  b.writeUInt8(MINOR, SUMMED)

  return b
}

/**
 * Makes a block.
 *
 * @param block the block
 * @param spacing how far apart its heights are (m)
 * @param known what knows them
 * @returns its bytes
 */
async function makeBlock(block: Block, spacing: number, known: Known): Promise<Buffer> {
  const places = range(0, ROWS * COLUMNS - 1).map(i => {
    const { lat, lon } = offset(block, Math.floor(i / COLUMNS) * spacing, i % COLUMNS * spacing)

    return { lat: lat / DEGREE, lon: lon / DEGREE }
  })
  // (the vehicle is heard in between)
  await setImmediate()

  return bytesOf(block, await known.heights(places), spacing)
}

/**
 * Makes the blocks of a file.
 *
 * @param rows the blocks, row by row
 * @param spacing how far apart their heights are (m)
 * @param known what knows them
 * @returns the file
 */
async function makeFile(rows: readonly Block[][], spacing: number, known: Known): Promise<TerrainFile> {
  const pieces: TerrainFile['pieces'] = []
  const { base } = rows[0]![0]!
  for (const row of rows) {
    const blocks: Buffer[] = []
    for (const block of row) {
      // eslint-disable-next-line no-await-in-loop -- one after the other: there are many
      blocks.push(await makeBlock(block, spacing, known))
    }
    const at = (strideOf(base, spacing) * row[0]!.x + row[0]!.y) * SIZE
    // (a block that nothing is known of is as good as none)
    const any = blocks.some(block => block.readBigUInt64LE(0) > 0n)
    pieces.push(...any ? [{ at, data: new Uint8Array(Buffer.concat(blocks)) }] : [])
  }

  return { name: `${squareOf({ lat: base.lat / DEGREE, lon: base.lon / DEGREE })}.DAT`, pieces }
}

/**
 * Makes the files of an area.
 *
 * @param box the area
 * @param spacing how far apart the heights are (m)
 * @param known what knows them
 * @returns the files of which anything is known, or null when the area is too large
 */
export async function makeTerrain(box: EarthBox, spacing: number, known: Known): Promise<TerrainFile[] | null> {
  // (too large however the blocks are, so that they aren't counted one by one)
  if ((box.north - box.south) * (box.east - box.west) > 25) {
    return null
  }
  const squares = range(Math.floor(box.south), Math.floor(box.north)).flatMap(lat => (
    range(Math.floor(box.west), Math.floor(box.east)).map(lon => ({ lat: lat * DEGREE, lon: lon * DEGREE }))
  ))
  const all = squares.map(base => rowsOf(base, box, spacing).filter(row => row.length > 0)).filter(rows => rows.length > 0)
  if (all.flat(2).length > MOST) {
    return null
  }
  const files: TerrainFile[] = []
  for (const rows of all) {
    // eslint-disable-next-line no-await-in-loop -- one after the other: they are large
    files.push(await makeFile(rows, spacing, known))
  }

  return files.filter(({ pieces }) => pieces.length > 0)
}
