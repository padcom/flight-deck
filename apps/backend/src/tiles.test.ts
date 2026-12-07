// The maps' tiles and the ground's heights: fetched once, and kept.
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { deflateRawSync } from 'node:zlib'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { heightIn, squareOf } from './srtm'
import { Terrain, firstOfZip } from './terrain'
import { Tiles, pictureType } from './tiles'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5, 6, 7, 8])
let cacheDir = ''

beforeEach(async () => {
  cacheDir = await mkdtemp(join(tmpdir(), 'tiles-'))
})

afterEach(() => rm(cacheDir, { recursive: true }))

/**
 * A ZIP of one file.
 *
 * @param data what the file holds
 * @returns the ZIP
 */
function zipOf(data: Buffer): Buffer {
  const packed = deflateRawSync(data)
  const [local, central, end] = [Buffer.alloc(31), Buffer.alloc(47), Buffer.alloc(22)]
  local.writeUInt16LE(1, 26)
  local.write('a', 30)
  central.writeUInt32LE(0x02014b50)
  central.writeUInt16LE(8, 10)
  central.writeUInt32LE(packed.length, 20)
  end.write('PK\u0005\u0006', 'latin1')
  end.writeUInt32LE(local.length + packed.length, 16)

  return Buffer.concat([local, packed, central, end])
}

it('throws away what it kept', async () => {
  const tiles = new Tiles({ cacheDir, userAgent: 'test', fetch: () => Promise.resolve(new Response(PNG)) })
  await tiles.tile('https://a/1', false)
  expect(await tiles.empty()).toEqual({ ok: true })
  expect(await tiles.tile('https://a/1', true)).toEqual({ ok: false, code: 'OFFLINE_MISS' })
  expect(await new Tiles({ cacheDir: null, userAgent: 'test' }).empty()).toEqual({ ok: true })
})

it('fetches a tile once, and has it offline', async () => {
  const asked = vi.fn(() => Promise.resolve(new Response(PNG)))
  const tiles = new Tiles({ cacheDir, userAgent: 'test', fetch: asked })
  expect(await tiles.tile('https://a/1', true)).toEqual({ ok: false, code: 'OFFLINE_MISS' })
  expect(await tiles.tile('https://a/1', false)).toEqual({ ok: true, data: PNG, type: 'image/png' })
  expect(await tiles.tile('https://a/1', false)).toMatchObject({ ok: true })
  expect(await tiles.tile('https://a/1', true)).toMatchObject({ ok: true })
  expect(asked).toHaveBeenCalledTimes(1)
})

it('says why there is no tile', async () => {
  const answer = (response: () => Promise<Response>): Tiles => new Tiles({ cacheDir: null, userAgent: 'test', fetch: response })
  const codeOf = (tiles: Tiles, url = 'https://a/1'): Promise<unknown> => tiles.tile(url, false)
  expect(await codeOf(answer(() => Promise.resolve(new Response('', { status: 404 }))))).toMatchObject({ code: 'NOT_FOUND' })
  expect(await codeOf(answer(() => Promise.resolve(new Response('<html>'))))).toMatchObject({ code: 'BAD_TYPE' })
  expect(await codeOf(answer(() => Promise.reject(new Error('gone'))))).toMatchObject({ code: 'UNAVAILABLE' })
  const fine = answer(() => Promise.resolve(new Response(PNG)))
  expect(await codeOf(fine, 'file://host/share/1.png')).toMatchObject({ code: 'BAD_REQUEST' })
  expect(pictureType(new Uint8Array([0xff, 0xd8, 0xff]))).toBe('image/jpeg')
})

it('knows how high the ground is', async () => {
  const square = Buffer.alloc(3 * 3 * 2)
  Array.from({ length: 9 }, (_, i) => square.writeInt16BE(i * 10, i * 2))
  expect(firstOfZip(zipOf(square))).toEqual(square)
  expect([squareOf({ lat: 46.5, lon: 7.2 }), squareOf({ lat: -0.5, lon: -70.1 })]).toEqual(['N46E007', 'S01W071'])
  expect(heightIn(square, { lat: 46.5, lon: 7.5 })).toBe(40)
  expect(heightIn(square, { lat: 46.75, lon: 7.25 })).toBe(20)
  const asked = vi.fn((url: unknown) => Promise.resolve(
    (url as string).includes('N46E007') ? new Response(new Uint8Array(zipOf(square))) : new Response('', { status: 404 }),
  ))
  const terrain = new Terrain({ cacheDir, userAgent: 'test', fetch: asked })
  const places = [{ lat: 46.5, lon: 7.5 }, { lat: 46.75, lon: 7.25 }, { lat: 1.5, lon: 1.5 }]
  expect(await terrain.heights(places)).toEqual([40, 20, null])
  expect(await new Terrain({ cacheDir, userAgent: 'test', fetch: asked }).heights([{ lat: 46.5, lon: 7.5 }])).toEqual([40])
  expect(asked).toHaveBeenCalledTimes(2)
})

it("takes tiles of the user's own from the disk", async () => {
  const tiles = new Tiles({ cacheDir: null, userAgent: 'x' })
  await writeFile(join(cacheDir, '1.png'), PNG)
  expect(await tiles.tile(pathToFileURL(join(cacheDir, '1.png')).href, true)).toMatchObject({ ok: true, type: 'image/png' })
  expect(await tiles.tile(pathToFileURL(join(cacheDir, '2.png')).href, false)).toEqual({ ok: false, code: 'NOT_FOUND' })
  // (what is no picture is never shown)
  await writeFile(join(cacheDir, 'secret'), 'secret')
  expect(await tiles.tile(pathToFileURL(join(cacheDir, 'secret')).href, false)).toEqual({ ok: false, code: 'BAD_TYPE' })
})
