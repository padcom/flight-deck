// The ground of the 3D map: the map's tiles around a place, bent to how high the ground is.
import { type LatLon, TILE, project, unproject } from '@flight-deck/ui-map'
import type { Vector } from './matrix'

/** How many pieces a tile has each way. */
export const PIECES = 12

/** How many tiles there are each way from the one in the middle. */
const AROUND = 3

/** How many metres a degree of latitude is. */
const DEGREE_M = 111_320

/** From how far (m) each zoom of the map is looked at. */
const ZOOMS: readonly (readonly [distance: number, zoom: number])[] = [[300, 18], [800, 17], [2000, 16], [5000, 15], [12_000, 14]]

/** A tile. */
export interface Tile {
  /** Its name. */
  key: string
  /** The zoom. */
  z: number
  /** The column. */
  x: number
  /** The row. */
  y: number
  /** The corners of its pieces, row by row from the north-west. */
  places: LatLon[]
}

/**
 * The map's zoom for a camera.
 *
 * @param distance from how far it looks (m)
 * @returns the zoom
 */
export function zoomFor(distance: number): number {
  return ZOOMS.find(([far]) => distance <= far)?.[1] ?? 13
}

/**
 * A tile of the map.
 *
 * @param z the zoom
 * @param x the column
 * @param y the row
 * @returns the tile
 */
function tileAt(z: number, x: number, y: number): Tile {
  const corners = Array.from({ length: (PIECES + 1) ** 2 }, (_, i) => [i % (PIECES + 1), Math.floor(i / (PIECES + 1))] as const)

  return {
    key: `${z}/${x}/${y}`, z, x, y,
    places: corners.map(([right, down]) => unproject((x + right / PIECES) * TILE, (y + down / PIECES) * TILE, z)),
  }
}

/**
 * The tiles around a place.
 *
 * @param at the place
 * @param zoom the zoom
 * @returns the tiles, those in the middle first
 */
export function tilesAround(at: LatLon, zoom: number): Tile[] {
  const middle = project(at.lat, at.lon, zoom)
  const [x, y] = [Math.floor(middle.x / TILE), Math.floor(middle.y / TILE)]
  const wide = AROUND * 2 + 1
  const steps = Array.from({ length: wide ** 2 }, (_, i) => [i % wide - AROUND, Math.floor(i / wide) - AROUND] as const)
  const inside = (to: number): boolean => to >= 0 && to < 2 ** zoom

  return steps.sort((a, b) => Math.hypot(...a) - Math.hypot(...b))
    .filter(([right, down]) => inside(x + right) && inside(y + down))
    .map(([right, down]) => tileAt(zoom, x + right, y + down))
}

/**
 * A place, from another.
 *
 * @param origin the other
 * @param at the place
 * @param up how high it is (m above the other's height)
 * @returns east, north and up (m)
 */
export function localOf(origin: LatLon, at: LatLon, up: number): Vector {
  const east = (at.lon - origin.lon) * DEGREE_M * Math.cos(origin.lat * Math.PI / 180)

  return [east, (at.lat - origin.lat) * DEGREE_M, up]
}

/**
 * The corners of a tile's pieces, as they are drawn.
 *
 * @param tile the tile
 * @param origin where the middle is
 * @param heights how high the ground is at each (m above the sea; null: not known)
 * @param base how high the middle is (m above the sea)
 * @returns five numbers of each: east, north, up, and where it is on the tile's picture
 */
export function cornersOf(tile: Tile, origin: LatLon, heights: readonly (number | null)[], base: number): Float32Array {
  return Float32Array.from(tile.places.flatMap((place, i) => [
    ...localOf(origin, place, (heights[i] ?? base) - base),
    i % (PIECES + 1) / PIECES,
    Math.floor(i / (PIECES + 1)) / PIECES,
  ]))
}

/** The triangles of a tile, as numbers of its corners. */
export const TRIANGLES = Uint16Array.from(Array.from({ length: PIECES ** 2 }, (_, i) => {
  const corner = Math.floor(i / PIECES) * (PIECES + 1) + i % PIECES
  const below = corner + PIECES + 1

  return [corner, below, corner + 1, corner + 1, below, below + 1]
}).flat())
