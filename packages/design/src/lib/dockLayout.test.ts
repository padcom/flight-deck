// A dock layout's pure parts: which kept layouts are used, and how a panel grows.
import { expect, it } from 'vitest'
import { DOCK_STEP, beginning, isLayoutOf, resized } from './dockLayout'

it('takes a kept layout of the panels there are, some of them closed', () => {
  expect(isLayoutOf({ panels: { b: {}, a: {} } }, ['a', 'b'])).toBe(true)
  expect(isLayoutOf({ panels: { a: {} } }, ['a', 'b'])).toBe(true)
  expect(isLayoutOf({ panels: {} }, ['a', 'b'])).toBe(true)
  expect(isLayoutOf({ panels: { a: {}, b: {}, c: {} } }, ['a', 'b'])).toBe(false)
})

it.each([[null], [undefined], ['x'], [{}], [{ panels: null }], [{ panels: 3 }]])('does not take %j for a layout', raw => {
  expect(isLayoutOf(raw, ['a'])).toBe(false)
})

it('begins with a share of the layout, across or down', () => {
  const size = { width: 1000, height: 600 }
  expect(beginning({ panel: 'a', side: 'left', share: 0.4 }, size)).toEqual({ initialWidth: 400 })
  expect(beginning({ panel: 'a', side: 'below' }, size)).toEqual({ initialHeight: 300 })
  expect(beginning({ panel: 'a', side: 'within' }, size)).toEqual({})
})

it('grows and shrinks a panel a step at a time, on one side', () => {
  const size = { width: 400, height: 300 }
  expect(resized(size, 'wider')).toEqual({ width: 400 + DOCK_STEP })
  expect(resized(size, 'narrower')).toEqual({ width: 400 - DOCK_STEP })
  expect(resized(size, 'taller')).toEqual({ height: 300 + DOCK_STEP })
  expect(resized(size, 'shorter')).toEqual({ height: 300 - DOCK_STEP })
})
