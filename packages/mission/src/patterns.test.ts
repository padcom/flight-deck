// Missions of a pattern, and polygons made larger.
import { expect, it } from 'vitest'
import { distanceBetween } from './geometry'
import { circleSurvey, facadeItems, grownPolygon, splineCircle, textPlaces } from './patterns'
import { areaOf, surveyLines } from './survey'

const AT = { lat: 52, lon: 21 }
const TOWER = { radius: 50, from: 10, to: 20, step: 5, start: 0 }

it('climbs round a place in splines, after a round at the lowest height', () => {
  const [look, ...flown] = splineCircle(AT, TOWER)
  expect([look!.command, look!.lat]).toEqual([201, 52])
  expect(new Set(flown.map(item => item.command))).toEqual(new Set([82]))
  expect(flown.map(item => item.alt)).toEqual([10, 10, 10, 10, 10, 11.25, 12.5, 13.75, 15, 16.25, 17.5, 18.75, 20])
  expect(splineCircle(AT, { ...TOWER, to: 0 }).at(-1)!.alt).toBe(10)
})

it('takes pictures all round a place', () => {
  const items = circleSurvey(AT, TOWER, 6)
  expect(items).toHaveLength(1 + 3 * 6 * 2)
  expect(items.filter(item => item.command === 203)).toHaveLength(18)
  expect(items.at(-2)!.alt).toBe(20)
})

it('writes letters', () => {
  const places = textPlaces('i l', AT, 60, 0)
  expect(places).toHaveLength(5)
  expect(distanceBetween(places[0]!, places[1]!)).toBeCloseTo(60, 0)
  expect(places[2]!.lon).toBeGreaterThan(places[0]!.lon)
})

it('makes a polygon larger or smaller, whichever way it goes', () => {
  const square = [{ lat: 0, lon: 0 }, { lat: 0, lon: 0.001 }, { lat: 0.001, lon: 0.001 }, { lat: 0.001, lon: 0 }]
  const side = 111.32
  for (const polygon of [square, square.toReversed(), [...square, square[0]!]]) {
    expect(areaOf(grownPolygon(polygon, 10)!) / (side + 20) ** 2).toBeCloseTo(1, 2)
    expect(areaOf(grownPolygon(polygon, -10)!) / (side - 20) ** 2).toBeCloseTo(1, 2)
    expect(grownPolygon(polygon, -60)).toBeNull()
  }
  expect(grownPolygon(square.slice(0, 2), 5)).toBeNull()
})

it('flies along a wall to and fro, looking at it', () => {
  const wall = [{ lat: 0, lon: 0 }, { lat: 0, lon: 0.001 }]
  const items = facadeItems(wall, { distance: 11.132, side: 'left', from: 5, to: 10, step: 5, trigger: 3, takeoff: true })
  expect(items.map(item => item.command)).toEqual([22, 16, 115, 206, 16, 115, 16, 115, 16, 115, 206, 20])
  // (it goes east, with the vehicle north of it, looking south)
  expect(items.filter(item => item.command === 16).map(({ lat, lon, alt }) => [lat, lon, alt])).toEqual([
    [0.0001, 0, 5], [0.0001, 0.001, 5], [0.0001, 0.001, 10], [0.0001, 0, 10],
  ])
  expect(items[2]!.p1).toBe(180)
  expect(facadeItems(wall, { distance: 5, side: 'right', from: 5, to: 5, step: 5, trigger: 0 })[1]!.p1).toBe(0)
})

it('goes round and round inwards', () => {
  const square = [{ lat: 0, lon: 0 }, { lat: 0, lon: 0.001 }, { lat: 0.001, lon: 0.001 }, { lat: 0.001, lon: 0 }]
  const rounds = surveyLines(square, { angle: 0, spacing: 11.132, overshoot: 0, spiral: true, start: 'northEast' })
  expect(rounds).toHaveLength(5)
  expect(rounds.map(round => Math.round(round[0]!.lat * 1e5))).toEqual([95, 85, 75, 65, 55])
})
