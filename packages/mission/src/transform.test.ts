// Items moved, turned and made anew.
import { expect, it } from 'vitest'
import { offsetPlace } from './geometry'
import { missionItem } from './survey'
import { middleOf, shiftedItem, withPattern } from './transform'

const HOME = { lat: 52, lon: 21 }

it('turns places and headings', () => {
  const north = { ...missionItem(16, { ...offsetPlace(HOME, 100, 0), alt: 5 }), id: 1 }
  const east = offsetPlace(HOME, 100, 90)
  const moved = shiftedItem(north, { from: HOME, to: HOME, turn: 90 })!
  expect([moved.lat, moved.lon].map(value => value!.toFixed(5))).toEqual([east.lat.toFixed(5), east.lon.toFixed(5)])
  expect(shiftedItem({ ...missionItem(115, { p1: 300 }), id: 2 }, { from: HOME, to: HOME, turn: 90 })).toEqual({ p1: 30 })
  expect(shiftedItem({ ...missionItem(115, { p1: 300, p4: 1 }), id: 2 }, { from: HOME, to: HOME, turn: 90 })).toBeNull()
  expect(shiftedItem({ ...missionItem(20, {}), id: 3 }, { from: HOME, to: HOME, turn: 90 })).toBeNull()
})

it('takes a mission elsewhere as large as it is, farther north too', () => {
  const to = { lat: 65, lon: 10 }
  const moved = shiftedItem({ ...missionItem(16, offsetPlace(HOME, 100, 90)), id: 1 }, { from: HOME, to, turn: 0 })!
  expect(moved.lon).toBeCloseTo(offsetPlace(to, 100, 90).lon, 6)
  expect(middleOf([HOME, to])).toEqual({ lat: 58.5, lon: 15.5 })
})

it('makes a pattern anew where it was, and the jumps go where they went', () => {
  const item = (id: number, command: number, p1 = 0, pattern?: number) => ({ ...missionItem(command, { p1 }), id, pattern })
  const items = [
    item(1, 16), item(2, 16, 0, 7), item(3, 16, 0, 7), item(4, 20), item(5, 177, 4), item(6, 177, 3), item(7, 177, 1),
  ]
  const made = [missionItem(82, {}), missionItem(82, {}), missionItem(82, {})]
  const after = withPattern(items, 7, made)
  expect(after.map(({ command }) => command)).toEqual([16, 82, 82, 82, 20, 177, 177, 177])
  expect(after.slice(5).map(({ p1 }) => p1)).toEqual([5, 2, 1])
  expect(after[1]!.pattern).toBe(7)
  expect(withPattern(items, 8, made).slice(-3).map(({ command }) => command)).toEqual([82, 82, 82])
})
