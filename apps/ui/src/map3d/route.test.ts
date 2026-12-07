// What the 3D map draws over the ground.
import { FRAME_ABOVE_HOME, FRAME_ABSOLUTE, FRAME_TERRAIN } from '@flight-deck/mission'
import { expect, it } from 'vitest'
import { flownTo, missionOf } from './route'

it('keeps the way flown', () => {
  const way = flownTo([], { lat: 1, lon: 2, alt: 3 })
  expect(flownTo(way, { lat: 1, lon: 2, alt: 3.5 })).toBe(way)
  expect(flownTo(way, { lat: 1, lon: 2, alt: 5 })).toHaveLength(2)
})

it('knows how high the mission is', () => {
  const at = { lat: 1, lon: 2, alt: 50 }
  const route = [FRAME_ABSOLUTE, FRAME_TERRAIN, FRAME_ABOVE_HOME].map(frame => ({ ...at, frame }))
  expect(missionOf(route, [300, 300, 300], 100).map(({ alt }) => alt)).toEqual([50, 350, 150])
  expect(missionOf(route, [], 100)[1]!.alt).toBe(150)
})
