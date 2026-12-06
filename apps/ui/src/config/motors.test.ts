import { expect, it } from 'vitest'
import { letterOf, motorCount } from './motors'

it('knows how many motors a frame has, and their letters', () => {
  expect([motorCount(1), motorCount(2), motorCount(12), motorCount(undefined)]).toEqual([4, 6, 12, 8])
  expect([letterOf(1), letterOf(4)]).toEqual(['A', 'D'])
})
