// Where the maps' tiles come from.
import { expect, it } from 'vitest'
import { createPreferences } from '../preferences'
import { PROVIDERS, tileAddress } from './providers'
import { MOST_TILES, createTiles, tilesOf } from './tiles'

it('makes the addresses of the tiles', () => {
  const [osm, esri, mapbox] = ['osm', 'esri', 'mapbox'].map(name => PROVIDERS.find(({ id }) => id === name)!)
  const own = PROVIDERS.at(-1)!
  expect(tileAddress(osm!, '', [3, 1, 2])).toBe('https://tile.openstreetmap.org/3/1/2.png')
  expect(tileAddress(esri!, '', [3, 1, 2])).toMatch(/tile\/3\/2\/1$/u)
  expect(tileAddress(mapbox!, ' ', [3, 1, 2])).toBeNull()
  expect(tileAddress(mapbox!, 'a&b', [3, 1, 2])).toMatch(/access_token=a%26b$/u)
  expect(tileAddress(own, 'http://me/{z}/{x}/{-y}', [3, 1, 2])).toBe('http://me/3/1/5')
  expect(tileAddress(own, 'http://me?b={bbox}', [0, 0, 0])).toMatch(/b=-20037508.*,-20037508.*,20037508.*,20037508/u)
})

it('lists the tiles of an area, no more than can be kept', () => {
  expect(tilesOf([{ lat: 0.1, lon: 0.1 }], 1, 3)).toEqual([[1, 1, 0], [2, 2, 1], [3, 4, 3]])
  expect(tilesOf([{ lat: 10, lon: 10 }, { lat: -10, lon: -10 }], 1, 19)).toHaveLength(MOST_TILES + 1)
})

it('asks the backend for the tiles of the map chosen', async () => {
  const { settings } = createPreferences({ getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
  const asked: unknown[] = []
  const answers = [{ ok: true, data: new Uint8Array(1), type: 'image/png' }, { ok: false, code: 'NOT_FOUND' }]
  const tiles = createTiles({
    request: ((_: string, params: unknown) => {
      asked.push(params)

      return Promise.resolve(answers[asked.length - 1])
    }) as never,
  }, settings)
  expect(await tiles.tile(1, 0, 0)).toMatchObject({ contentType: 'image/png' })
  settings.mapSource.value = 'esri'
  await expect(tiles.tile(1, 0, 0)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  settings.mapSource.value = 'mapbox'
  await expect(tiles.tile(1, 0, 0)).rejects.toMatchObject({ code: 'BAD_REQUEST' })
  expect(asked.map(params => new URL((params as { url: string }).url).host)).toEqual(
    ['tile.openstreetmap.org', 'server.arcgisonline.com'],
  )
})
