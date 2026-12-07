// What an item is on the wire: degrees as whole numbers, and the numbers a command without a place keeps there as they are.
import { expect, it } from 'vitest'
import { definitionOf, freshItem } from './catalog'
import { emptyPlan } from './model'
import { fromWire, toWire } from './wire'

it('keeps the shutter of a camera as it is, whatever frame the vehicle says', () => {
  const sent = toWire(freshItem(definitionOf(203), emptyPlan(), 1))
  expect(sent).toMatchObject({ command: 203, frame: 2, x: 1, y: 0 })
  const back = fromWire({ ...sent, frame: 0 })
  expect(definitionOf(203).fields[0]!.read({ ...back, id: 1 })).toBe(1)
  expect(toWire(back)).toMatchObject({ x: 1, y: 0 })
})

it('sets home at the place given unless it says where the vehicle is (param1 of 1)', () => {
  const item = freshItem(definitionOf(179), emptyPlan(), 1)
  const choices = definitionOf(179).fields[0]!.choices!.map(choice => [choice.value, choice.labelKey])
  expect(choices).toEqual([[0, 'plan.choice.givenPlace'], [1, 'plan.choice.whereItIs']])
  expect(toWire({ ...item, lat: 52, lon: 21 })).toMatchObject({ p1: 0, x: 520000000, y: 210000000 })
})

it('waits with a command the vehicle flies, not one that delays the next action', () => {
  expect(definitionOf(93)).toMatchObject({ id: 'delay', nav: true, place: 'none' })
})
