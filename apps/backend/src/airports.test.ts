// The airports of the world.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { Airports } from './airports'

const CSV = `"id","ident","type","name","latitude_deg","longitude_deg","elevation_ft"
1,"A","small_airport","Small, with a ""comma""",52.1,21.1,300
2,"B","large_airport","Large",52.2,20.9,
3,"C","closed","Closed",52.2,20.9,
4,"D","heliport","Far",10,20,5
`

it('fetches the list once, and tells of those in a place, the largest first', async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'airports-'))
  const fetch = vi.fn(() => Promise.resolve(new Response(CSV)))
  const box = { south: 52, north: 53, west: 20, east: 22 }
  const options = { cacheDir, userAgent: 'test', fetch }
  const airports = new Airports(options)
  expect(await airports.within(box)).toEqual([
    { name: 'Large', rank: 3, lat: 52.2, lon: 20.9 }, { name: 'Small, with a "comma"', rank: 1, lat: 52.1, lon: 21.1 },
  ])
  await airports.within(box)
  expect(await new Airports(options).within(box)).toHaveLength(2)
  expect(fetch).toHaveBeenCalledTimes(1)
  await rm(cacheDir, { recursive: true })
})

it('has none without a network, and asks again', async () => {
  const fetch = vi.fn(() => Promise.reject(new Error('offline')))
  const airports = new Airports({ cacheDir: null, userAgent: 'test', fetch })
  const box = { south: 0, north: 1, west: 0, east: 1 }
  expect(await airports.within(box)).toEqual([])
  expect(await airports.within(box)).toEqual([])
  expect(fetch).toHaveBeenCalledTimes(2)
})
