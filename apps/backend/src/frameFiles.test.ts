import { expect, it, vi } from 'vitest'
import { FrameFiles } from './frameFiles'

it("lists and reads ArduPilot's parameter files of frames", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>()
  const files = new FrameFiles('x', fetch)
  fetch.mockResolvedValueOnce(Response.json([{ name: 'A B.param' }, { name: 'README.md' }]))
  expect(await files.list()).toEqual(['A B.param'])
  fetch.mockResolvedValueOnce(new Response('X,1'))
  expect(await files.read('A B.param')).toBe('X,1')
  expect(String(fetch.mock.calls[1]![0])).toMatch(/Frame_params\/A%20B\.param$/u)
  fetch.mockResolvedValue(new Response('', { status: 404 }))
  expect([await files.list(), await files.read('x')]).toEqual([[], null])
})
