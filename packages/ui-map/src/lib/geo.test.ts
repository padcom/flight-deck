// The map's geometry: the projection and its inverse, the poles and the antimeridian, a drag and a zoom that keeps the place
// under the pointer, the tiles that cover a screen (wrapped, nearest first, none beyond the poles) and where a position is on
// screen.
import { expect, it } from 'vitest'
import {
  MAX_LAT,
  MAX_ZOOM,
  MIN_ZOOM,
  TILE,
  type View,
  fitView,
  panView,
  placeAt,
  project,
  screenOf,
  tileKey,
  tilesIn,
  unproject,
  worldSize,
  wrapLon,
  zoomView,
} from './geo'

const SIZE = { width: 800, height: 600 }

it('puts the origin of the map in the middle of the world, and the world a tile wide at zoom 0', () => {
  expect(worldSize(0)).toBe(TILE)
  expect(worldSize(3)).toBe(TILE * 8)
  expect(project(0, 0, 0)).toEqual({ x: 128, y: 128 })
  expect(project(0, -180, 2)).toEqual({ x: 0, y: 512 })
})

it('gives back the position of a pixel it made from it, at every zoom, within a millimetre of the ground', () => {
  for (const zoom of [0, 5, 12, 19]) {
    const { x, y } = project(47.397742, 8.545594, zoom)
    const back = unproject(x, y, zoom)

    expect(back.lat).toBeCloseTo(47.397742, 8)
    expect(back.lon).toBeCloseTo(8.545594, 8)
  }
})

it('cuts the latitude where the projection ends, and wraps the longitude round the antimeridian', () => {
  expect(project(90, 0, 3).y).toBeCloseTo(0, 6)
  expect(project(-90, 0, 3).y).toBeCloseTo(worldSize(3), 6)
  expect(unproject(0, -10_000, 3).lat).toBe(MAX_LAT)
  expect(wrapLon(190)).toBe(-170)
  expect(wrapLon(-190)).toBe(170)
  expect(wrapLon(180)).toBe(-180)
  expect(project(0, 181, 2).x).toBeCloseTo(project(0, -179, 2).x, 9)
})

const VIEW = { lat: 47.4, lon: 8.5, zoom: 10 }

it('moves the map with the pointer: the centre goes the other way', () => {
  const moved = panView(VIEW, 100, 0)

  expect(moved.lon).toBeLessThan(VIEW.lon)
  expect(moved.lat).toBeCloseTo(VIEW.lat, 6)
  expect(panView(moved, -100, 0).lon).toBeCloseTo(VIEW.lon, 9)
  expect(panView(VIEW, 0, 100).lat).toBeGreaterThan(VIEW.lat)
})

it('does not drag the centre past a pole', () => {
  expect(panView({ lat: 80, lon: 0, zoom: 3 }, 0, 100_000).lat).toBeLessThanOrEqual(MAX_LAT)
  expect(panView({ lat: -80, lon: 0, zoom: 3 }, 0, -100_000).lat).toBeGreaterThanOrEqual(-MAX_LAT)
})

it('zooms about the middle without moving the centre', () => {
  const first = zoomView(VIEW, 1, { x: 400, y: 300 }, SIZE)

  expect(first.zoom).toBe(11)
  expect(first.lat).toBeCloseTo(VIEW.lat, 6)
  expect(first.lon).toBeCloseTo(VIEW.lon, 6)
})

it('zooms about a point so that the place under the point stays where it is', () => {
  const second = zoomView(VIEW, 1, { x: 700, y: 100 }, SIZE)
  const centre = project(VIEW.lat, VIEW.lon, 10)
  // the place that was under (700, 100) is under it still
  const before = unproject(centre.x + 300, centre.y - 200, 10)
  const after = screenOf(second, SIZE, before.lat, before.lon)

  expect(after.x).toBeCloseTo(700, 4)
  expect(after.y).toBeCloseTo(100, 4)
})

it('stays where it is at the ends of the zoom range', () => {
  const top = { ...VIEW, zoom: MAX_ZOOM }
  const bottom = { ...VIEW, zoom: MIN_ZOOM }

  expect(zoomView(top, 1, { x: 1, y: 1 }, SIZE)).toBe(top)
  expect(zoomView(bottom, -1, { x: 1, y: 1 }, SIZE)).toBe(bottom)
})

it('covers the screen, the tile at the middle first, and names each by zoom, column and row', () => {
  const places = tilesIn({ lat: 47.4, lon: 8.5, zoom: 10 }, SIZE)
  const centre = project(47.4, 8.5, 10)
  const [first] = places
  const middle = `10/${Math.floor(centre.x / TILE)}/${Math.floor(centre.y / TILE)}`

  expect(places.length).toBeGreaterThanOrEqual(12)
  expect(places.length).toBeLessThanOrEqual(20)
  expect(first ? tileKey(first.z, first.x, first.y) : '').toBe(middle)
  expect(places.every(place => place.left + TILE > 0 && place.left < SIZE.width && place.top + TILE > 0)).toBe(true)
})

it('wraps the columns round the antimeridian and shows the one tile of zoom 0 as often as the screen holds it', () => {
  const wrapped = tilesIn({ lat: 0, lon: 179.9, zoom: 3 }, SIZE)
  const columns = new Set(wrapped.map(place => place.x))

  expect(columns.has(7) && columns.has(0)).toBe(true)
  expect(wrapped.every(place => place.x >= 0 && place.x < 8)).toBe(true)
  const world = tilesIn({ lat: 0, lon: 0, zoom: 0 }, SIZE)

  expect(world.every(place => place.x === 0 && place.y === 0)).toBe(true)
  expect(world.length).toBeGreaterThanOrEqual(3)
})

it('has no row beyond the poles', () => {
  const places = tilesIn({ lat: MAX_LAT, lon: 0, zoom: 4 }, SIZE)

  expect(places.every(place => place.y >= 0 && place.y < 16)).toBe(true)
  expect(Math.min(...places.map(place => place.y))).toBe(0)
})

it('puts the centre of the view in the middle of the screen, and north above south', () => {
  const view = { lat: 47.4, lon: 8.5, zoom: 12 }

  expect(screenOf(view, SIZE, 47.4, 8.5)).toEqual({ x: 400, y: 300 })
  expect(screenOf(view, SIZE, 47.41, 8.5).y).toBeLessThan(300)
  expect(screenOf(view, SIZE, 47.4, 8.51).x).toBeGreaterThan(400)
})

it('takes the copy of the world that is nearest, so that the antimeridian is no seam', () => {
  const view = { lat: 0, lon: 179.99, zoom: 6 }

  expect(Math.abs(screenOf(view, SIZE, 0, -179.99).x - 400)).toBeLessThan(10)
})

/**
 * How far two places overflow the map with its margin at a zoom (px; negative when they fit).
 *
 * @param zoom the zoom
 * @returns the larger of the two overflows
 */
function overflowAt(zoom: number): number {
  const [a, b] = [project(47.502, 8.5, zoom), project(47.5, 8.504, zoom)]

  return Math.max(b.x - a.x - (SIZE.width - 96), b.y - a.y - (SIZE.height - 96))
}

it('has none for no place', () => {
  expect(fitView([], SIZE)).toBeNull()
})

it('is centred between the places, at the zoom where they fit with a margin', () => {
  const view = fitView([{ lat: 47.5, lon: 8.5 }, { lat: 47.502, lon: 8.504 }], SIZE) as View

  expect(view.lat).toBeCloseTo(47.501, 3)
  expect(view.lon).toBeCloseTo(8.502, 3)
  expect(overflowAt(view.zoom)).toBeLessThanOrEqual(0)
  // one zoom closer would not fit
  expect(overflowAt(view.zoom + 1)).toBeGreaterThan(0)
})

it('does not go closer than the zoom it is given for one place, or places that are the same', () => {
  expect(fitView([{ lat: 47.5, lon: 8.5 }], SIZE)?.zoom).toBe(17)
  expect(fitView([{ lat: 47.5, lon: 8.5 }, { lat: 47.5, lon: 8.5 }], SIZE, 15)?.zoom).toBe(15)
})

it('shows the whole world for places that no zoom fits', () => {
  expect(fitView([{ lat: -60, lon: -170 }, { lat: 60, lon: 170 }], { width: 100, height: 100 })?.zoom).toBe(MIN_ZOOM)
})

const WARSAW: View = { lat: 52.2297, lon: 21.0122, zoom: 16 }

it('is the centre of the view for the middle of the map, and gives back the point a place was drawn at', () => {
  const middle = placeAt(WARSAW, SIZE, { x: SIZE.width / 2, y: SIZE.height / 2 })

  expect(middle.lat).toBeCloseTo(WARSAW.lat, 6)
  expect(middle.lon).toBeCloseTo(WARSAW.lon, 6)
  const point = screenOf(WARSAW, SIZE, 52.2302, 21.0131)
  const back = placeAt(WARSAW, SIZE, point)

  expect(back.lat).toBeCloseTo(52.2302, 6)
  expect(back.lon).toBeCloseTo(21.0131, 6)
})

it('turns: the way it faces is up, and every place is found where it is drawn', () => {
  const view = { lat: 47.4, lon: 8.5, zoom: 14, bearing: 90 }
  const east = screenOf(view, SIZE, 47.4, 8.51)
  expect(east.x).toBeCloseTo(SIZE.width / 2, 6)
  expect(east.y).toBeLessThan(SIZE.height / 2)
  const at = { x: 100, y: 500 }
  const { lat, lon } = placeAt(view, SIZE, at)
  const back = screenOf(view, SIZE, lat, lon)
  expect([back.x, back.y].map(Math.round)).toEqual([100, 500])
  const dragged = panView(view, 30, -20)
  const moved = screenOf(dragged, SIZE, lat, lon)
  expect([moved.x, moved.y, dragged.bearing].map(Number).map(Math.round)).toEqual([130, 480, 90])
  const zoomed = screenOf(zoomView(view, 1, at, SIZE), SIZE, lat, lon)
  expect([zoomed.x, zoomed.y].map(Math.round)).toEqual([100, 500])
})

it('covers a map that is turned, and draws the tiles larger past their last zoom', () => {
  const straight = tilesIn({ lat: 47.4, lon: 8.5, zoom: 10 }, SIZE)
  expect(tilesIn({ lat: 47.4, lon: 8.5, zoom: 10, bearing: 45 }, SIZE).length).toBeGreaterThan(straight.length)
  const close = tilesIn({ lat: 47.4, lon: 8.5, zoom: MAX_ZOOM }, SIZE)
  expect(new Set(close.map(({ z, size }) => `${z} ${size}`))).toEqual(new Set([`19 ${TILE * 8}`]))
})
