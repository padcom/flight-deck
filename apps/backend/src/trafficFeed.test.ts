// Other aircraft heard of on the network.
import { MemoryStream } from '@flight-deck/mavlink'
import { expect, it, vi } from 'vitest'
import { type Known, TrafficFeed, readAnswer, readLine } from './trafficFeed'

/** What never ends. */
const NEVER = new Promise(() => {
  // (nothing ends it)
})

it('reads the lines of a receiver', () => {
  expect(readLine('MSG,3,1,1,4CA2D6,1,,,,,,1000,,,51.5,-0.1,,,0,0,0,0')).toMatchObject({ icao: 0x4ca2d6, lat: 51.5, lon: -0.1 })
  expect(readLine('MSG,1,1,1,4CA2D6,1,,,,,RYR12  ,,,,,,,,,,,')).toEqual({ icao: 0x4ca2d6, callsign: 'RYR12' })
  expect(readLine('MSG,4,1,1,4CA2D6,1,,,,,,,100,90,,,600,,,,,')).toMatchObject({ heading: 90, climb: 3.048 })
  expect(readLine('STA,,5,179,400AE7')).toBeNull()
})

it('reads what a service answers', () => {
  const ac = [{ hex: '~' }, {
    hex: 'a1b2c3', flight: 'UAL1 ', lat: 1, lon: 2, alt_baro: 'ground', gs: 0, track: 10, squawk: '7700',
  }]
  expect(readAnswer({ ac })).toEqual([
    { icao: 0xa1b2c3, callsign: 'UAL1', squawk: '7700', lat: 1, lon: 2, alt: 0, speed: 0, heading: 10 },
  ])
  expect(readAnswer(null)).toEqual([])
})

it('listens to a receiver, and stops when it is told of another', async () => {
  const [near, far] = MemoryStream.pair()
  const heard: Known[] = []
  const open = vi.fn(() => Promise.resolve(near))
  const feed = new TrafficFeed({
    open, get: () => Promise.reject(new Error('no')), where: () => null, hear: one => heard.push(one),
    wait: () => NEVER,
  })
  feed.use('localhost:30003')
  await far.write(new TextEncoder().encode('MSG,3,1,1,4CA2D6,1,,,,,,1000,,,51.5,-0.1,,,0,0,0,0\nMSG,'))
  await vi.waitFor(() => expect(heard).toHaveLength(1))
  expect(open).toHaveBeenCalledWith('localhost', 30_003)
  feed.use('')
})

it('asks a service about where the vehicle is', async () => {
  const get = vi.fn(() => Promise.resolve({ ac: [{ hex: '5', lat: 1, lon: 2 }] }))
  const heard: Known[] = []
  const feed = new TrafficFeed({
    open: () => Promise.reject(new Error('no')), get, where: () => ({ lat: 52, lon: 21 }), hear: one => heard.push(one),
    wait: () => NEVER,
  })
  feed.use('https://example.org/')
  await vi.waitFor(() => expect(heard).toHaveLength(1))
  expect(get).toHaveBeenCalledWith('https://example.org/v2/point/52/21/100')
})
