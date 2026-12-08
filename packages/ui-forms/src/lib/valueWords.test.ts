import { expect, it } from 'vitest'
import { valueWords } from './valueWords'

it('is the name of the value, else the unit, else nothing', () => {
  const delay = { values: { 0: 'Disabled' }, units: 's' }

  expect(valueWords(delay, 0)).toBe('Disabled')
  expect(valueWords(delay, 10)).toBe('s')
  expect(valueWords({ values: { 0.1: 'Slow' } }, Math.fround(0.1))).toBe('Slow')
  expect(valueWords({ values: { 1: 'On' } }, 2)).toBe('')
  expect(valueWords(undefined, 1)).toBe('')
})

it('has no name for a parameter made of bits', () => {
  expect(valueWords({ values: { 1: 'All' }, bits: { 0: 'All' } }, 1)).toBe('')
})
