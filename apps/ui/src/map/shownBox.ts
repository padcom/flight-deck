// The part of the earth a map shows.
import type { EarthBox } from '@flight-deck/contract'
import { type Size, type View, placeAt } from '@flight-deck/ui-map'

/**
 * The part of the earth a map shows.
 *
 * @param view what the map shows
 * @param size its size
 * @returns the part
 */
export function shownBox(view: View, size: Size): EarthBox {
  const { width, height } = size
  const corners = [[0, 0], [width, 0], [0, height], [width, height]].map(([x, y]) => placeAt(view, size, { x: x!, y: y! }))
  const [lats, lons] = [corners.map(({ lat }) => lat), corners.map(({ lon }) => lon)]

  return { south: Math.min(...lats), north: Math.max(...lats), west: Math.min(...lons), east: Math.max(...lons) }
}
