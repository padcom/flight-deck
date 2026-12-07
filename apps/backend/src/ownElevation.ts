// The ground's heights in files of the user's own, in a folder: GeoTIFF, DTED and SRTM's (.hgt).
import type { Position } from '@flight-deck/mission'
import { readFile, readdir } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { readGeoTiff } from './geotiff'
import { heightIn, squareOf } from './srtm'

/** What knows the heights of a part of the ground. */
export type Heights = (place: Position) => number | null

/** The headers of a DTED file, those of one of its columns, and what follows that. */
const DTED_HEADERS = 3428
const COLUMN_HEADER = 8
const COLUMN_END = 4

/**
 * The height between the four samples round a point.
 *
 * @param x the column
 * @param y the row
 * @param at a sample: NaN when it is none
 * @returns the height, or null
 */
function between(x: number, y: number, at: (x: number, y: number) => number): number | null {
  const [x0, y0] = [Math.floor(x), Math.floor(y)]
  const [fx, fy] = [x - x0, y - y0]
  const parts: [number, number, number][] = [
    [x0, y0, (1 - fx) * (1 - fy)], [x0 + 1, y0, fx * (1 - fy)], [x0, y0 + 1, (1 - fx) * fy], [x0 + 1, y0 + 1, fx * fy],
  ]
  const height = parts.filter(([, , share]) => share > 0).reduce((sum, [col, row, share]) => sum + at(col, row) * share, 0)

  return Number.isNaN(height) ? null : height
}

/**
 * The heights of a GeoTIFF.
 *
 * @param data the file
 * @returns them
 */
export function geoTiffHeights(data: Uint8Array): Heights {
  const tiff = readGeoTiff(data)
  const at = (x: number, y: number): number => tiff.sample(x, y, 0)
  // (a sample is of the middle of its pixel; at the edges it goes for all of it)
  const inside = (value: number, size: number): number => Math.min(size - 1, Math.max(0, value - 0.5))

  return place => {
    const [x, y] = tiff.pixelOf(place)
    const within = [x >= 0, y >= 0, x <= tiff.width, y <= tiff.height].every(Boolean)

    return within ? between(inside(x, tiff.width), inside(y, tiff.height), at) : null
  }
}

/**
 * Degrees as a DTED file writes them.
 *
 * @param text such as `0210000E`
 * @returns degrees
 */
function dtedDegrees(text: string): number {
  const { d, m, s, side } = /^(?<d>\d{3})(?<m>\d\d)(?<s>\d\d)(?<side>[NSEW])$/u.exec(text)!.groups as Record<string, string>
  const degrees = Number(d) + Number(m) / 60 + Number(s) / 3600

  return /[SW]/u.test(side!) ? -degrees : degrees
}

/**
 * The heights of a DTED file.
 *
 * @param data the file
 * @returns them
 */
export function dtedHeights(data: Uint8Array): Heights {
  const b = Buffer.from(data.buffer, data.byteOffset, data.length)
  const part = (from: number, to: number): string => b.toString('latin1', from, to)
  if (part(0, 4) !== 'UHL1') {
    throw new Error('no DTED')
  }
  const [west, south] = [dtedDegrees(part(4, 12)), dtedDegrees(part(12, 20))]
  // (tenths of a second between the samples)
  const [dx, dy] = [Number(part(20, 24)) / 36_000, Number(part(24, 28)) / 36_000]
  const [columns, rows] = [Number(part(47, 51)), Number(part(51, 55))]
  const at = (x: number, y: number): number => {
    if (![x >= 0, y >= 0, x < columns, y < rows].every(Boolean)) {
      return NaN
    }
    const raw = b.readUInt16BE(DTED_HEADERS + x * (COLUMN_HEADER + 2 * rows + COLUMN_END) + COLUMN_HEADER + 2 * y)

    return raw === 0xffff ? NaN : (raw & 0x7fff) * (raw & 0x8000 ? -1 : 1)
  }

  return ({ lat, lon }) => between((lon - west) / dx, (lat - south) / dy, at)
}

/**
 * The heights of an SRTM file, which is of the square it is named for.
 *
 * @param data the file
 * @param name its name
 * @returns them
 */
export function hgtHeights(data: Uint8Array, name: string): Heights {
  const square = Buffer.from(data.buffer, data.byteOffset, data.length)

  return place => (name.toUpperCase().startsWith(squareOf(place)) ? heightIn(square, place) : null)
}

/** What reads each kind of file. */
const READERS: Readonly<Record<string, (data: Uint8Array, name: string) => Heights>> = {
  '.tif': geoTiffHeights, '.tiff': geoTiffHeights, '.hgt': hgtHeights,
  '.dt0': dtedHeights, '.dt1': dtedHeights, '.dt2': dtedHeights,
}

/**
 * The heights of a file.
 *
 * @param folder its folder
 * @param name its name
 * @returns them, or none when it can't be read
 */
async function heightsOf(folder: string, name: string): Promise<Heights[]> {
  try {
    const read = READERS[extname(name).toLowerCase()]

    return read === undefined ? [] : [read(new Uint8Array(await readFile(join(folder, name))), name)]
  } catch {
    return []
  }
}

/**
 * The heights of a folder's files.
 *
 * @param folder the folder ('' for none)
 * @returns what knows them, a file each
 */
export async function ownHeights(folder: string): Promise<Heights[]> {
  try {
    const names = folder === '' ? [] : (await readdir(folder)).sort()
    const found = await Promise.all(names.map(name => heightsOf(folder, name)))

    return found.flat()
  } catch {
    return []
  }
}
