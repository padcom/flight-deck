// Surveys of a polygon, and circles.
import { expect, it } from 'vitest'
import { distanceBetween, offsetPlace } from './geometry'
import {
  areaOf, cameraSpacing, circlePlaces, longestSide, surveyFigures, surveyFootprints, surveyItems, surveyLines, surveyRoute,
} from './survey'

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
  expect(items.map(one => [one.command, one.p1])).toEqual([[22, 20], [16, 0], [206, 12], [16, 0], [206, 0], [20, 0]])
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
  const { area, distance, lines, pictures } = surveyFigures(SQUARE, surveyLines(SQUARE, PLAN), 50)
  expect([Math.round(area / 100), Math.round(distance), lines, pictures]).toEqual([100, 475, 4, 10])
  expect(surveyFigures([], [], 50)).toEqual({ area: 0, distance: 0, lines: 0, pictures: 0 })
})

it('begins where it is asked to, and is flown across too', () => {
  const at = (start: 'northEast' | 'southWest' | 'home') => surveyRoute(SQUARE, { ...PLAN, start, home: SQUARE[1]! })[0]!
  expect(at('northEast').lat).toBeGreaterThan(52.0008)
  expect(at('northEast').lon).toBeGreaterThan(21.001)
  expect(at('southWest').lat).toBeCloseTo(52, 5)
  expect(at('home').lon).toBeLessThan(21.0003)
  expect(surveyLines(SQUARE, { ...PLAN, cross: true })).toHaveLength(8)
  const [line] = surveyLines(SQUARE, { ...PLAN, leadIn: 20 })
  expect(distanceBetween(line![0]!, line![1]!)).toBeCloseTo(120, 0)
})

it('flies along a corridor', () => {
  const lines = surveyLines([[0, 0], [100, 0], [100, 100]].map(place), { ...PLAN, spacing: 10, corridor: 20 })
  expect(lines.map(line => line.length)).toEqual([3, 3])
  const [left, right] = [lines[0]!, lines[1]!.toReversed()]
  expect(distanceBetween(left[0]!, right[0]!)).toBeCloseTo(10, 0)
  expect(distanceBetween(left[1]!, right[1]!)).toBeCloseTo(14.1, 0)
  expect(left[0]!.lon).toBeLessThan(21)
})

it('takes pictures in other ways, at a speed, looking one way, in several flights', () => {
  const commands = (more: object) => surveyItems(SQUARE, { ...PLAN, spacing: 50, trigger: 40, ...more }).map(one => one.command)
  expect(commands({ shutter: 'lines' })).toEqual([16, 206, 16, 206, 16, 206, 16, 206])
  expect(commands({ shutter: 'camera' }).filter(one => one === 203)).toHaveLength(8)
  expect(commands({ shutter: 'servo', servo: 9, pwm: 1900 }).filter(one => one === 184)).toHaveLength(8)
  expect(commands({ trigger: 0, heading: 90, speed: 5 })).toEqual([178, 16, 115, 16, 115, 16, 115, 16, 115])
  expect(commands({ trigger: 0, takeoff: true, split: 2 })).toEqual([22, 16, 16, 20, 22, 16, 16, 20])
})

it('goes past the two edges, and begins early, by different lengths', () => {
  const [there, back] = surveyLines(SQUARE, { ...PLAN, spacing: 50, overshoot: 10, overshoot2: 30 })
  expect(distanceBetween(there![0]!, there![1]!)).toBeCloseTo(140, 0)
  expect(there![0]!.lat).toBeLessThan(52)
  expect(distanceBetween(there![0]!, { ...SQUARE[0]!, lon: there![0]!.lon })).toBeCloseTo(30, 0)
  expect(distanceBetween(back![0]!, back![1]!)).toBeCloseTo(140, 0)
  const lengths = (more: object) => surveyLines(SQUARE, { ...PLAN, spacing: 50, leadIn: 20, ...more })
    .map(line => Math.round(distanceBetween(line[0]!, line[1]!)))
  expect([lengths({}), lengths({ leadIn2: 5 }), lengths({ leadIn2: -1 })]).toEqual([[120, 120], [120, 105], [120, 120]])
})

it('leaves lines out for a vehicle that turns widely, and flies every one', () => {
  const east = (lanes: number) => surveyLines(SQUARE, { ...PLAN, spacing: 20, lanes })
    .map(([at]) => Math.round(distanceBetween(ORIGIN, { lat: 52, lon: at!.lon })))
  expect(east(0)).toEqual([10, 30, 50, 70, 90])
  expect(east(1)).toEqual([10, 50, 90, 30, 70])
  expect(east(9).toSorted((a, b) => a - b)).toEqual([10, 30, 50, 70, 90])
})

it('spirals as many rounds as it is told, the way it is told, from the edge', () => {
  const rounds = (more: object) => surveyLines(SQUARE, { ...PLAN, spacing: 10, spiral: true, ...more })
  expect([rounds({}).length, rounds({ laps: 2 }).length]).toEqual([5, 2])
  const [edge] = rounds({ edge: true, clockwiseLaps: -1 })
  expect(distanceBetween(edge![0]!, SQUARE[0]!)).toBeLessThan(0.5)
  expect(edge![1]!.lat).toBeGreaterThan(52.0008)
  const [first, second] = rounds({ clockwiseLaps: 1 })
  expect(first![1]!.lat).toBeGreaterThan(first![0]!.lat + 0.0005)
  expect(second![1]!.lon).toBeGreaterThan(second![0]!.lon + 0.0005)
})

it('moves a servo along the lines, waits, curves, lands at home and goes on as fast as before', () => {
  const items = (more: object) => surveyItems(SQUARE, { ...PLAN, spacing: 100, trigger: 40, ...more })
  const said = (more: object) => items(more).map(({ command, p1, p2, p3, p4 }) => [command, p1, p2, p3, p4])
  const servo = { servo: 9, pwm: 1100, pwm2: 1900, cycle: 2 }
  expect(said({ ...servo, shutter: 'servoLines' }).filter(([command]) => command === 183))
    .toEqual([[183, 9, 1100, 0, 0], [183, 9, 1900, 0, 0]])
  expect(said({ ...servo, shutter: 'servoRepeat' }).filter(([command]) => command === 184))
    .toEqual([[184, 9, 1100, 999, 2], [184, 9, 1100, 0, 2]])
  expect(items({ trigger: 0, delay: 3, spline: true }).map(({ command, p1 }) => [command, p1])).toEqual([[16, 3], [16, 3]])
  expect(items({ trigger: 0, spline: true }).map(({ command }) => command)).toEqual([82, 82])
  const whole = items({ trigger: 0, takeoff: true, land: true, home: ORIGIN, speed: 8, speedAfter: 5 })
  expect(whole.map(({ command, p2 }) => [command, p2])).toEqual([[22, 0], [178, 8], [16, 0], [16, 0], [178, 5], [21, 0]])
  expect(whole.at(-1)).toMatchObject({ lat: 52, lon: 21, alt: 0 })
})

it('knows what ground the pictures show, and the longest side', () => {
  const lines = surveyLines(SQUARE, { ...PLAN, spacing: 100 })
  const shown = surveyFootprints(lines, { trigger: 60, heading: -1, across: 40, along: 20 })
  expect(shown).toHaveLength(3)
  const [a, b, c] = shown[0]!
  expect([distanceBetween(a!, b!), distanceBetween(b!, c!)].map(Math.round)).toEqual([20, 40])
  expect(surveyFootprints([], { trigger: 0, heading: -1, across: 1, along: 1 })).toEqual([])
  expect([longestSide([[0, 0], [0, 50], [20, 50], [20, 0]].map(place)), longestSide([])].map(Math.round)).toEqual([90, 0])
})
