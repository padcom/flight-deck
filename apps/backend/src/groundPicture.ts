// A picture of the ground in a GeoTIFF, made small enough to be drawn over a map.
import type { GroundPicture } from '@flight-deck/contract'
import { type GeoTiff, readGeoTiff } from './geotiff'

/** The most pixels a side has. */
const MOST = 2048

/**
 * A pixel's colours.
 *
 * @param tiff the file
 * @param x its column
 * @param y its row
 * @returns red, green, blue, opacity
 */
function colours(tiff: GeoTiff, x: number, y: number): number[] {
  const count = Math.min(tiff.bands, 4)
  const all = Array.from({ length: count }, (_, band) => tiff.sample(x, y, band))
  const grey = count < 3 ? [all[0]!, all[0]!, all[0]!] : all.slice(0, 3)
  const seen = all.some(Number.isNaN) ? 0 : 255

  return [...grey, count === 4 ? Math.min(seen, all[3]!) : seen]
}

/**
 * The picture of a GeoTIFF.
 *
 * @param data the file
 * @returns the picture, or null when it can't be read
 */
export function groundPicture(data: Uint8Array): GroundPicture | null {
  try {
    const tiff = readGeoTiff(data)
    const step = Math.max(1, Math.ceil(Math.max(tiff.width, tiff.height) / MOST))
    const [width, height] = [Math.ceil(tiff.width / step), Math.ceil(tiff.height / step)]
    const pixels = new Uint8Array(width * height * 4)
    for (let i = 0; i < width * height; i += 1) {
      pixels.set(colours(tiff, i % width * step, Math.floor(i / width) * step), i * 4)
    }
    const [right, bottom] = [width * step, height * step]

    return { width, height, pixels, corners: [tiff.placeOf(0, 0), tiff.placeOf(right, 0), tiff.placeOf(0, bottom)] }
  } catch {
    return null
  }
}
