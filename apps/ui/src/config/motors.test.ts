import { expect, it } from 'vitest'
import { layoutOf, letterOf, motorCount } from './motors'

it('knows how many motors a frame has, and their letters', () => {
  expect([motorCount(1), motorCount(2), motorCount(12), motorCount(undefined)]).toEqual([4, 6, 12, 8])
  expect([letterOf(1), letterOf(4)]).toEqual(['A', 'D'])
})

it('knows where the motors of a frame are', () => {
  // (a quad in an X: A is at the front right, on output 1, turning counter-clockwise)
  expect(layoutOf(1, 1)).toMatchObject([
    { motor: 1, order: 1, turn: 'CCW', roll: -0.5, pitch: 0.5 }, { motor: 4 }, { motor: 2 }, { motor: 3 },
  ])
  expect(layoutOf(99, undefined)).toEqual([])
})
