// The stand-in tile service: OpenStreetMap's address for a tile, the answers of the server as the codes the map knows, a tile
// that left the screen cancelled, and the switches of the settings.
import { expect, it, vi } from 'vitest'
import { OSM_SOURCE, httpTiles, tileUrl } from './httpTiles'

/**
 * A fetch that answers every tile the same way.
 *
 * @param status the HTTP status
 * @param type the content type
 * @returns the fetch
 */
function answering(status: number, type = 'image/png') {
  const response = () => new Response(new Uint8Array([1, 2]), { status, headers: { 'content-type': type } })

  return vi.fn<typeof fetch>(() => Promise.resolve(response()))
}

/**
 * The code a tile is refused with.
 *
 * @param promise the ask
 * @returns its code
 */
async function codeOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise

    return 'none'
  } catch (error) {
    return (error as { code?: unknown }).code
  }
}

it('asks OpenStreetMap for a tile by default, and gives its bytes and type', async () => {
  const fetch = answering(200)
  const tiles = httpTiles({ fetch })

  expect(await tiles.tile(3, 4, 5)).toEqual({ bytes: new Uint8Array([1, 2]), contentType: 'image/png' })
  expect(fetch.mock.calls[0]?.[0]).toBe('https://tile.openstreetmap.org/3/4/5.png')
  expect(tileUrl('https://t.example/{z}/{y}/{x}', 1, 2, 3)).toBe('https://t.example/1/3/2')
})

it('says what OpenStreetMap must be credited with, once asked', async () => {
  const tiles = httpTiles({ fetch: answering(200) })
  expect(tiles.info.value).toBeNull()
  await tiles.refresh()

  expect(tiles.info.value?.sources).toEqual([{
    id: 'osm',
    name: 'OpenStreetMap',
    attribution: OSM_SOURCE.attribution,
    attributionUrl: OSM_SOURCE.attributionUrl,
    allowOffline: false,
    custom: false,
  }])
})

it('gives the codes the map knows for what the server answers', async () => {
  expect(await codeOf(httpTiles({ fetch: answering(404) }).tile(1, 0, 0))).toBe('NOT_FOUND')
  expect(await codeOf(httpTiles({ fetch: answering(429) }).tile(1, 0, 0))).toBe('RATE_LIMITED')
  expect(await codeOf(httpTiles({ fetch: answering(503) }).tile(1, 0, 0))).toBe('UNAVAILABLE')
  expect(await codeOf(httpTiles({ fetch: answering(200, 'text/html') }).tile(1, 0, 0))).toBe('BAD_TYPE')
  expect(await codeOf(httpTiles({ fetch: () => Promise.reject(new TypeError('no network')) }).tile(1, 0, 0))).toBe('UNAVAILABLE')
})

it('cancels a tile that left the screen: it fails as ABORTED, which the map ignores', async () => {
  const fetcher = vi.fn<typeof fetch>((_url, init) => new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
  }))
  const tiles = httpTiles({ fetch: fetcher })
  const asked = codeOf(tiles.tile(2, 1, 1))
  tiles.cancelTile(2, 1, 1)

  expect(await asked).toBe('ABORTED')
})

it('asks for nothing when the tiles are switched off, or offline (it keeps none), or the source is unknown', async () => {
  const fetch = answering(200)
  const tiles = httpTiles({ fetch })
  tiles.enabled.value = false
  expect(await codeOf(tiles.tile(1, 0, 0))).toBe('DISABLED')
  tiles.enabled.value = true
  tiles.offline.value = true
  expect(await codeOf(tiles.tile(1, 0, 0))).toBe('OFFLINE_MISS')
  tiles.offline.value = false
  tiles.source.value = 'nowhere'

  expect(await codeOf(tiles.tile(1, 0, 0))).toBe('BAD_REQUEST')
  expect(fetch).not.toHaveBeenCalled()
})
