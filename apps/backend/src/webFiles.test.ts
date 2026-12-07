// Files of the web.
import { MissionEntry } from '@flight-deck/vehicle'
import { gzipSync } from 'node:zlib'
import { expect, it, vi } from 'vitest'
import { missionFile } from './missionFile'
import { cardFiles, fileOf } from './webFiles'

it('fetches the heights of squares, and nothing else', async () => {
  const fetch = vi.fn((url: string | URL | Request) => Promise.resolve(String(url).includes('N52E021')
    ? new Response(Uint8Array.from(gzipSync('heights')))
    : new Response(null, { status: 404 })))
  const files = await cardFiles(['N52E021', 'S01W001', '../x'], false, { userAgent: 'test', fetch })
  expect(files.map(({ name, data }) => [name, new TextDecoder().decode(data)])).toEqual([['N52E021.DAT', 'heights']])
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    'https://terrain.ardupilot.org/tilesdat3/N52E021.DAT.gz', 'https://terrain.ardupilot.org/tilesdat3/S01W001.DAT.gz',
  ])
  expect(await fileOf('not an address', { userAgent: 'test' })).toBeNull()
})

it('makes ArduPilot\'s file of a mission', () => {
  const file = missionFile([new MissionEntry(16, { frame: 3, x: 525_000_000, y: 212_500_000, z: 30 })], 'mission')
  const view = new DataView(file.buffer)
  expect(file).toHaveLength(48)
  expect([0, 2, 4, 6, 8].map(at => view.getUint16(at, true))).toEqual([0x763D, 0, 0, 0, 1])
  expect([view.getInt32(26, true), view.getInt32(30, true), view.getFloat32(34, true)]).toEqual([525_000_000, 212_500_000, 30])
  expect([view.getUint16(40, true), file[44]]).toEqual([16, 3])
})
