// Where a vehicle was at a time of its log.
import { expect, it } from 'vitest'
import { headingAt, placeAt, nearest } from './track'

const TRACK = [{ time: 1, lat: 0, lon: 0 }, { time: 2, lat: 0, lon: 1 }, { time: 3, lat: -1, lon: 1 }]

it('finds the last place before a time, and which way it went', () => {
  expect([0, 1, 2.5, 9].map(time => placeAt(TRACK, time))).toEqual([-1, 0, 1, 2])
  expect([0, 1, 2].map(i => headingAt(TRACK, i))).toEqual([90, 180, 0])
})

it('finds the place of a path that is nearest', () => {
  const track = [0, 1, 2].map(time => ({ time, lat: 50, lon: time }))
  expect(nearest(track, { lat: 51, lon: 1.2 })?.time).toBe(1)
  expect(nearest([], { lat: 0, lon: 0 })).toBeUndefined()
})
