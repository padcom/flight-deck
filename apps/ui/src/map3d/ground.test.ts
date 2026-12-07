// The ground of the 3D map.
import { expect, it } from 'vitest'
import { PIECES, TRIANGLES, cornersOf, localOf, tilesAround, zoomFor } from './ground'

it('takes the tiles around a place, the one it is on first', () => {
  const at = { lat: 52.2297, lon: 21.0122 }
  const tiles = tilesAround(at, 16)
  expect(tiles).toHaveLength(49)
  const { places } = tiles[0]!
  const [first, last] = [places[0]!, places.at(-1)!]
  expect([first.lat > at.lat, first.lon < at.lon, last.lat < at.lat, last.lon > at.lon]).toEqual([true, true, true, true])
  const corners = cornersOf(tiles[0]!, at, places.map((_, i) => (i === 0 ? null : 130)), 100)
  expect(corners).toHaveLength((PIECES + 1) ** 2 * 5)
  expect([corners[2], corners[7], ...corners.slice(-2)]).toEqual([0, 30, 1, 1])
  expect(Math.max(...TRIANGLES)).toBe(places.length - 1)
})

it('measures from the middle, and looks closer from nearby', () => {
  expect(localOf({ lat: 60, lon: 20 }, { lat: 60.001, lon: 20.001 }, 5).map(Math.round)).toEqual([56, 111, 5])
  expect([100, 1500, 1e6].map(zoomFor)).toEqual([18, 16, 13])
})
