import { expect, it } from 'vitest'
import { fuzzyCost } from './index'

it.each([
  ['fencoff', 'FENCE_OFFSET', 1],
  ['FENC OFF', 'FENCE_OFFSET', 1],
  ['fnceoff', 'FENCE_OFFSET', 2],
  ['fence', 'FENCE_OFFSET', 0],
  ['calcomp', 'Calibrate compass', 1],
  ['offset', 'FENCE_OFFSET', 0],
  ['polacz', 'Połącz', 0],
])('finds %s in %s', (query, name, cost) => {
  expect(fuzzyCost(query, name)).toBe(cost)
})

it.each([
  ['fo', 'FENCE_OFFSET'],
  ['', 'FENCE_OFFSET'],
  ['offfenc', 'FENCE_OFFSET'],
  ['fencoffx', 'FENCE_OFFSET'],
  ['cet', 'FENCE_OFFSET'],
  ['abc', ''],
])('does not find %s in %s', (query, name) => {
  expect(fuzzyCost(query, name)).toBeNull()
})
