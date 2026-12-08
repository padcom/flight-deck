// The survey of a wall.
import { expect, it } from 'vitest'
import { surveyItems } from './survey'
import { type Wall, wallItems, wallLines } from './wall'

/** East along the equator; the vehicle flies north of it. */
const LINE = [{ lat: 0, lon: 0 }, { lat: 0, lon: 0.001 }]
const WALL: Wall = { distance: 11.132, side: 'left', base: 0, height: 10, first: 5, step: 5, trigger: 3 }

const commands = (wall: Wall, line = LINE): number[] => wallItems(line, wall).map(({ command }) => command)

it('flies along it to and fro, higher each time, looking at it', () => {
  const items = wallItems(LINE, WALL)
  expect(items.map(item => item.command)).toEqual([205, 16, 206, 115, 16, 115, 16, 115, 16, 115, 206, 205])
  expect(items.filter(item => item.command === 16).map(({ lat, lon, alt }) => [lat, lon, alt])).toEqual([
    [0.0001, 0, 5], [0.0001, 0.001, 5], [0.0001, 0.001, 10], [0.0001, 0, 10],
  ])
  expect(items.filter(item => item.command === 115).map(({ p1 }) => p1)).toEqual([180, 180, 180, 180])
  expect(wallItems(LINE, { ...WALL, side: 'right' })[3]!.p1).toBe(0)
  expect([wallItems(LINE.slice(1), WALL), wallItems(LINE, { ...WALL, step: 0 })]).toEqual([[], []])
})

it('puts the lines no further apart than is asked, up to the top and not over it', () => {
  expect(wallLines(LINE, { ...WALL, height: 17 }).map(({ alt }) => alt)).toEqual([5, 9, 13, 17])
  expect(wallLines(LINE, { ...WALL, height: 3 }).map(({ alt }) => alt)).toEqual([5])
})

it('leans with a slope, and looks square to it', () => {
  const [low, high] = wallLines(LINE, { ...WALL, slope: 45, first: 0 })
  // (8 m out of the foot and 8 m over it; the line above is as far in as it is up)
  expect([low!.tilt, low!.alt, Math.round(low!.places[0]!.lat * 111_319.5)]).toEqual([45, 7.87, 8])
  const top = wallLines(LINE, { ...WALL, slope: 45, first: 0 }).at(-1)!
  expect([top.alt, Math.round(top.places[0]!.lat * 111_319.5)]).toEqual([17.87, -2])
  expect(high!.alt - low!.alt).toBeLessThan(5 * Math.SQRT1_2)
  expect(wallLines(LINE, { ...WALL, slope: 45, tilt: 10 })[0]!.tilt).toBe(10)
  expect(wallItems(LINE, { ...WALL, slope: 45 })[0]).toMatchObject({ command: 205, p1: -45 })
})

it('goes up benches: straight up, then in over the next', () => {
  const lines = wallLines(LINE, { ...WALL, base: 2, benches: 2, berm: 5.566 })
  expect(lines.map(({ alt, bench }) => [alt, bench])).toEqual([[7, 0], [12, 0], [17, 1], [22, 1]])
  expect(lines.map(({ places }) => Math.round(places[0]!.lat * 1e6))).toEqual([100, 100, 50, 50])
  const ways = wallItems(LINE, { ...WALL, base: 2, benches: 2, berm: 5.566 }).filter(({ command }) => command === 16)
  expect(ways[4]).toMatchObject({ lat: ways[3]!.lat, lon: ways[3]!.lon, alt: 17 })
  expect(ways[5]).toMatchObject({ lat: 0.00005, alt: 17 })
})

it('flies more lines at the foot, looking further down', () => {
  const tilts = wallItems(LINE, { ...WALL, toeRuns: 2, toeTilt: 50 }).filter(({ command }) => command === 205).map(({ p1 }) => p1)
  expect(tilts).toEqual([-90, -50, 0, 0])
})

it('takes off over the first line, and comes home clear of all it flew', () => {
  const items = wallItems(LINE, { ...WALL, takeoff: true })
  expect([items[0], items[1], items.at(-1)]).toMatchObject([{ command: 22, alt: 15 }, { command: 16, alt: 15 }, { command: 20 }])
  const deep = wallItems(LINE, { ...WALL, base: -40, takeoff: true, land: true, home: { lat: 1, lon: 1 } })
  expect(deep.slice(-3)).toMatchObject([
    { command: 16, lat: 0.0001, alt: 10 }, { command: 16, lat: 1, alt: 10 }, { command: 21, lat: 1 },
  ])
  expect(deep[0]).toMatchObject({ command: 22, alt: 10 })
  const back = wallItems(LINE, { ...WALL, height: 5, back: true, takeoff: true }).filter(({ command }) => command === 16)
  expect(back.at(-1)).toMatchObject({ lon: 0 })
})

it('is flown in several flights, at a speed, with waits', () => {
  const items = wallItems(LINE, { ...WALL, takeoff: true, split: 2, speed: 3, speedAfter: 8, delay: 4 })
  expect(items.filter(({ command }) => command === 22)).toHaveLength(2)
  expect(items.filter(({ command }) => command === 178).map(({ p2 }) => p2)).toEqual([3, 8, 3, 8])
  expect(items.filter(({ command }) => command === 16).some(({ p1 }) => p1 === 4)).toBe(true)
})

it('takes the pictures in any way a survey does, and more at the corners', () => {
  expect(commands({ ...WALL, shutter: 'lines' }).filter(command => command === 206)).toHaveLength(4)
  const single = commands({ ...WALL, trigger: 50, shutter: 'camera', height: 5 })
  expect(single).toEqual([205, 16, 115, 203, 16, 115, 203, 16, 115, 203, 16, 115, 203, 205])
  expect(commands({ ...WALL, shutter: 'servoLines' }).filter(command => command === 183)).toHaveLength(4)
  const bend = [...LINE, { lat: 0.001, lon: 0.001 }]
  const corners = wallItems(bend, { ...WALL, trigger: 0, height: 5, corners: true }).filter(({ command }) => command === 115)
  expect(corners.map(({ p1 }) => p1)).toEqual([180, 180, 180, 90, 90, 90, 90])
})

it('makes waypoints along the lines of any survey, with no pictures', () => {
  const square = [...LINE, { lat: 0.001, lon: 0.001 }, { lat: 0.001, lon: 0 }]
  const items = surveyItems(square, {
    angle: 0, spacing: 60, overshoot: 0, altitude: 10, trigger: 40, takeoff: false, shutter: 'waypoints',
  })
  expect(new Set(items.map(({ command }) => command))).toEqual(new Set([16]))
  expect(items).toHaveLength(8)
})
