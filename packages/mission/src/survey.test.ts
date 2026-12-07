// Surveys of a polygon, and circles.
import { expect, it } from 'vitest'
import { distanceBetween, offsetPlace } from './geometry'
import { areaOf, cameraSpacing, circlePlaces, surveyFigures, surveyItems, surveyRoute } from './survey'

const ORIGIN = { lat: 52, lon: 21 }
const place = ([north, east]: number[]) => offsetPlace(offsetPlace(ORIGIN, north!, 0), east!, 90)
/** A square of 100 m, by its corners. */
const SQUARE = [[0, 0], [100, 0], [100, 100], [0, 100]].map(place)
const PLAN = { altitude: 30, angle: 0, spacing: 25, overshoot: 0, trigger: 0, takeoff: false }

it('flies north and south over a square, the lines evenly apart', () => {
  const route = surveyRoute(SQUARE, PLAN)
  expect(route).toHaveLength(8)
  const metres = route.map(({ lat, lon }) => [
    distanceBetween(ORIGIN, { lat, lon: 21 }), distanceBetween(ORIGIN, { lat: 52, lon }),
  ])
  expect(metres.map(([north, east]) => [Math.round(north!), Math.round(east! * 2) / 2])).toEqual([
    [0, 12.5], [100, 12.5], [100, 37.5], [0, 37.5], [0, 62.5], [100, 62.5], [100, 87.5], [0, 87.5],
  ])
})

it('flies east and west at an angle of 90, and past the edge by the overshoot', () => {
  const route = surveyRoute(SQUARE, { ...PLAN, angle: 90, overshoot: 10, spacing: 100 })
  expect(route).toHaveLength(2)
  expect(distanceBetween(route[0]!, route[1]!)).toBeCloseTo(120, 0)
})

it('flies only over the polygon where it goes in', () => {
  const u = [[0, 0], [90, 0], [90, 30], [30, 30], [30, 60], [90, 60], [90, 90], [0, 90]]
    .map(place)
  // (a line from west to east at 60 m north crosses both arms)
  expect(surveyRoute(u, { angle: 90, spacing: 45, overshoot: 0 })).toHaveLength(6)
})

it('has no route without a polygon or a spacing', () => {
  expect(surveyRoute(SQUARE.slice(0, 2), PLAN)).toEqual([])
  expect(surveyRoute(SQUARE, { ...PLAN, spacing: 0 })).toEqual([])
  expect(surveyItems([], { ...PLAN, takeoff: true })).toEqual([])
})

it('takes off, has the camera take pictures along the route, and returns', () => {
  const items = surveyItems(SQUARE, { ...PLAN, spacing: 100, trigger: 12, takeoff: true })
  expect(items.map(one => [one.command, one.p1])).toEqual([[22, 0], [16, 0], [206, 12], [16, 0], [206, 0], [20, 0]])
})

it('works the spacing out from the camera', () => {
  const camera = { sensorWidth: 10, sensorHeight: 5, focal: 5, overlap: 80, sidelap: 60 }
  const { spacing, trigger } = cameraSpacing(camera, 50)
  expect(spacing).toBeCloseTo(40)
  expect(trigger).toBeCloseTo(10)
})

it('goes round a circle to where it began', () => {
  const places = circlePlaces(ORIGIN, { radius: 50, points: 4, start: 0, clockwise: true })
  expect(places).toHaveLength(5)
  expect(places.every(at => Math.abs(distanceBetween(ORIGIN, at) - 50) < 0.1)).toBe(true)
  expect(places[1]!.lon).toBeGreaterThan(21)
  expect(circlePlaces(ORIGIN, { radius: 50, points: 4, start: 0, clockwise: false })[1]!.lon).toBeLessThan(21)
})

it('measures the area of a polygon', () => {
  expect(areaOf(SQUARE) / 10_000).toBeCloseTo(1, 2)
})

it('says what a survey comes to', () => {
  const { area, distance, lines, pictures } = surveyFigures(SQUARE, surveyRoute(SQUARE, PLAN), 50)
  expect([Math.round(area / 100), Math.round(distance), lines, pictures]).toEqual([100, 475, 4, 10])
  expect(surveyFigures([], [], 50)).toEqual({ area: 0, distance: 0, lines: 0, pictures: 0 })
})
