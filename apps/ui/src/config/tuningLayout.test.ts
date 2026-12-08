// The layouts of the tuning pages against Mission Planner's specs of them.
import { expect, it } from 'vitest'
import { describePage, paramsOf } from './descriptor'
import { paramSpecOf } from './specs'
import { LAYOUTS, laidOut } from './tuningLayout'

it.each(Object.entries(LAYOUTS))('%s has every field of its page, once, under the words of its box', (screen, layout) => {
  const page = describePage(paramSpecOf(screen)!, () => true)
  const places = laidOut(layout, page, page)
  const boxes = places.flatMap(place => place.boxes)
  const controls = paramsOf(page).map(({ control }) => control)

  expect(boxes.flatMap(({ fields }) => fields.map(({ control }) => control)).toSorted()).toEqual(controls.toSorted())
  expect(boxes.filter(({ group, heading }) => group !== undefined && heading === undefined)).toEqual([])
  expect(paramsOf(page).filter(({ label }) => label === undefined)).toEqual([])
})

it('keeps the place of a field the vehicle does not have, and leaves out a box it has nothing for', () => {
  const spec = paramSpecOf('ConfigArducopter')!
  const page = describePage(spec, name => name === 'ATC_RAT_PIT_I')
  const places = laidOut(LAYOUTS.ConfigArducopter, page, describePage(spec, () => true))

  expect(places.map(({ column, row }) => [column, row])).toEqual([[2, 3]])
  expect(places[0]!.boxes[0]!.fields.map(({ item, label }) => [label?.text, item?.id])).toEqual([
    ['P', undefined],
    ['I', 'ATC_RAT_PIT_I'],
    ['D', undefined],
    ['IMAX', undefined],
    ['FLTE', undefined],
    ['FLTD', undefined],
    ['FLTT', undefined],
  ])
})
