// The recent list and the palette's open state, as a host keeps them.
import { afterEach, expect, it } from 'vitest'
import { createPaletteState, createRecentList, toggleUnlessCovered } from './state'

afterEach(() => {
  document.body.innerHTML = ''
})

it('reads the stored list, puts an entry used again first, and stores the new list', () => {
  const saved: string[] = []
  const recent = createRecentList('[{"id":"a","args":{}},{"id":"b","args":{"n":1}}]', text => saved.push(text))
  recent.used({ id: 'b', args: { n: 1 } })

  expect(recent.entries()).toEqual([{ id: 'b', args: { n: 1 } }, { id: 'a', args: {} }])
  expect(saved).toEqual(['[{"id":"b","args":{"n":1}},{"id":"a","args":{}}]'])
})

it('takes a missing or damaged stored list for an empty one', () => {
  expect(createRecentList().entries()).toEqual([])
  expect(createRecentList('{not json').entries()).toEqual([])
})

it('opens, closes and toggles the palette, and does not open it over another dialog', () => {
  const palette = createPaletteState()
  palette.show()
  expect(palette.open.value).toBe(true)
  palette.toggle()
  expect(palette.open.value).toBe(false)

  toggleUnlessCovered(palette)
  expect(palette.open.value).toBe(true)
  toggleUnlessCovered(palette)
  expect(palette.open.value).toBe(false)

  document.body.innerHTML = '<dialog open></dialog>'
  toggleUnlessCovered(palette)
  expect(palette.open.value).toBe(false)
})
