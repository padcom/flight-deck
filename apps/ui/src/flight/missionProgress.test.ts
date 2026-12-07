// How far along its mission the vehicle is.
import { fromWire } from '@flight-deck/mission'
import { expect, it } from 'vitest'
import { progressOf } from './missionProgress'

const item = (lat: number, command = 16) => ({
  ...fromWire({
    command, frame: 3, autocontinue: true, p1: 0, p2: 0, p3: 0, p4: 0, x: lat * 1e7, y: 21e7, z: 50,
  }), id: lat,
})

it('counts the way to the item it flies to, less what is left', () => {
  const items = [item(52), item(0, 178), item(52.01), item(52.02)]
  const { total } = progressOf(items, 1, 0)!
  expect(Math.round(total / 100)).toBe(22)
  expect(progressOf(items, 1, 500)!.done).toBe(0)
  // (Item 2 goes nowhere: it is the way to item 3.)
  expect(progressOf(items, 2, 100)!.done).toBeCloseTo(total / 2 - 100, 0)
  expect(progressOf(items, 4, 0)!.done).toBeCloseTo(total, 3)
  expect(progressOf(items, 9, 0)!.done).toBeCloseTo(total, 3)
  expect(progressOf([item(52)], 1, 0)).toBeNull()
})
