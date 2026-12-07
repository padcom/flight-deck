// What brings the ground of the 3D map.
import { expect, it, vi } from 'vitest'
import { GroundLoader } from './loader'

it('brings the tiles around a place once, and others when another is looked at', async () => {
  const painter = { ground: vi.fn(), picture: vi.fn(), keep: vi.fn() }
  const loader = new GroundLoader({
    painter, heights: places => Promise.resolve(places.map(() => 120)),
    tiles: {
      tile: (_z, x) => (x % 2 === 0
        ? Promise.resolve({ bytes: new Uint8Array(1), contentType: 'image/png' })
        : Promise.reject(new Error('none'))),
    },
    decode: () => Promise.resolve({} as ImageBitmap),
  })
  await loader.look({ lat: 52, lon: 21 }, 16)
  expect(loader.origin).toEqual({ lat: 52, lon: 21, base: 120 })
  expect(painter.ground).toHaveBeenCalledTimes(49)
  expect(painter.picture.mock.calls.length).toBeLessThan(49)
  await loader.look({ lat: 52, lon: 21 }, 16)
  expect(painter.ground).toHaveBeenCalledTimes(49)
  await loader.look({ lat: 53, lon: 21 }, 16)
  expect(loader.origin!.lat).toBe(53)
  expect(painter.ground).toHaveBeenCalledTimes(98)
})
