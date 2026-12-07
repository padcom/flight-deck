// The mission seen from the side.
import { expect, it } from 'vitest'
import { FRAME_ABOVE_HOME, FRAME_ABSOLUTE, FRAME_TERRAIN, type PlanItem } from './model'
import { formatKml, leastClearance, profileOf, routeOf, samplesOf } from './profile'
import { waypointsAt } from './survey'

const PLACES = [{ lat: 0, lon: 1 }, { lat: 0, lon: 1.01 }]

/**
 * A mission of two waypoints.
 *
 * @param frame the frame of their altitudes
 * @returns its items
 */
const items = (frame: number): PlanItem[] => waypointsAt(PLACES, 50).map((item, id) => ({ ...item, id, frame }))

it('knows how high the mission flies over the ground', () => {
  const samples = samplesOf(PLACES, 2)
  expect(samples.map(({ lon }) => lon)).toEqual([1, 1.005, 1.01])
  const at = (frame: number, home: number | null = 100) => profileOf(routeOf(items(frame)), samples, [100, 130, null], home)
  expect(at(FRAME_ABOVE_HOME).map(({ flown }) => flown)).toEqual([150, 150, 150])
  expect(leastClearance(at(FRAME_ABOVE_HOME))).toBe(20)
  expect(leastClearance(at(FRAME_TERRAIN))).toBe(50)
  expect(leastClearance(at(FRAME_ABSOLUTE))).toBe(-80)
  expect(leastClearance(at(FRAME_ABOVE_HOME, null))).toBeNull()
  expect(samplesOf([PLACES[0]!, PLACES[0]!], 9)).toHaveLength(2)
})

it('writes the mission as KML', () => {
  expect(formatKml('a<b', items(FRAME_ABOVE_HOME))).toMatch(/a&lt;b[^]*1,0,50 1\.01,0,50/u)
})
