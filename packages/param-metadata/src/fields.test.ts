import { expect, it } from 'vitest'
import { controlOf, enumOptions, isWholeType } from './fields'

it('a parameter with named bits is a bitmask, with named values a choice, else a number', () => {
  expect(controlOf({ bits: { 0: 'All' }, values: { 0: 'Off' } })).toBe('bits')
  expect(controlOf({ values: { 0: 'Off' } })).toBe('enum')
  expect(controlOf({ values: {}, units: 'cm' })).toBe('number')
  expect(controlOf(undefined)).toBe('number')
})

it('the named values are options, lowest first, without the codes that are not numbers', () => {
  expect(enumOptions({ '2': 'Hexa', '-1': 'Off', '1': 'Quad', 'x': 'Bad' })).toEqual([
    { value: -1, label: 'Off' },
    { value: 1, label: 'Quad' },
    { value: 2, label: 'Hexa' },
  ])
  expect(enumOptions(undefined)).toEqual([])
})

it('every type but a float holds whole numbers, and an unknown type is not said to', () => {
  expect(['INT8', 'UINT16', 'INT32'].map(isWholeType)).toEqual([true, true, true])
  expect(['REAL32', 'REAL64'].map(isWholeType)).toEqual([false, false])
  expect(isWholeType(undefined)).toBe(false)
})
