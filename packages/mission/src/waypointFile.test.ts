// Waypoint files and the wire: what goes out comes back the same, whatever the command.
import { expect, it } from 'vitest'
import { definitionOf } from './catalog'
import type { PlanItem } from './model'
import { problemsOf } from './validate'
import { WaypointFileError, formatWaypoints, parseWaypoints } from './waypointFile'
import { type BareItem, fromWire, toWire } from './wire'

const BASE = { p1: 0, p2: 0, p3: 0, p4: 0, autocontinue: true }
/** A takeoff, a waypoint without a yaw, a jump for ever, and a command the catalog does not name. */
const ITEMS: BareItem[] = [
  { ...BASE, command: 22, frame: 3, lat: null, lon: null, alt: 10 },
  { ...BASE, command: 16, frame: 10, p1: 2.5, p4: null, lat: 52.2297001, lon: -21.0122, alt: 20.5 },
  { ...BASE, command: 177, frame: 2, p1: 2, p2: -1, lat: null, lon: null, alt: null },
  { ...BASE, command: 211, frame: 2, p1: 1, p2: 1, lat: 7, lon: 3, alt: 4, autocontinue: false },
]
const withIds = (items: BareItem[]): PlanItem[] => items.map((item, id) => ({ ...item, id }))

it('gives back the mission a file was written from', () => {
  expect(parseWaypoints(formatWaypoints(withIds(ITEMS), { lat: 52, lon: 21, alt: 100 }))).toEqual(ITEMS)
})

it('gives back the mission that went over the wire', () => {
  expect(ITEMS.map(toWire).map(fromWire)).toEqual(ITEMS)
  expect(toWire(ITEMS[1]!)).toMatchObject({ x: 522297001, y: -210122000 })
  expect(toWire(ITEMS[3]!)).toMatchObject({ x: 7, y: 3, z: 4 })
})

it('reads a file of Mission Planner: the line of home left out, Windows line ends, the INT frames by their usual names', () => {
  const text = 'QGC WPL 110\r\n0\t1\t0\t16\t0\t0\t0\t0\t52.1\t21.1\t98.5\t1\r\n'
    + '1\t0\t6\t16\t0.00000000\t0.00000000\t0.00000000\t0.00000000\t52.22970000\t21.01220000\t20.000000\t1\r\n'
  expect(parseWaypoints(text)).toEqual([{ ...BASE, command: 16, frame: 3, lat: 52.2297, lon: 21.0122, alt: 20 }])
})

it.each([
  ['name,value', null],
  ['QGC WPL 120\n', null],
  ['', null],
  ['QGC WPL 110\n0 1 0 16 0 0 0 0 1 1 1 1\n1 0 3 16 0 0 0', 3],
  ['QGC WPL 110\n0 1 0 16 0 0 0 0 1 1 1 1\n\n1 0 3 16 0 0 0 0 NaN 1 1 1', 4],
  ['QGC WPL 110\n0 1 0 16 0 0 0 0 1 1 x 1', 2],
])('refuses %j', (text, line) => {
  expect(() => parseWaypoints(text)).toThrow(new WaypointFileError(line))
})

it('finds nothing wrong with a jump for ever, a speed change that leaves the throttle, or a command it does not name', () => {
  const items = withIds([
    ...ITEMS,
    { ...BASE, command: 178, frame: 2, p1: 1, p2: 5, p3: -1, lat: null, lon: null, alt: null },
    { ...BASE, command: 95, frame: 2, p1: 5, p2: null, p3: null, p4: null, lat: null, lon: null, alt: 0 },
  ])
  expect(problemsOf({ name: '', items, defaults: { alt: 20, frame: 3, low: 0 } })).toEqual([])
  expect(definitionOf(95)).toMatchObject({ id: 'other', nav: true })
  expect(definitionOf(209).nav).toBe(false)
})
