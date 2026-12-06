import { expect, it } from 'vitest'
import { FRAME_CLASSES, FRAME_TYPES, classChoices, typesOfClass } from './frames'

it('offers MP\'s classes and types, with its pictures where it has them', () => {
  expect(FRAME_CLASSES.map(c => c.value).join(',')).toBe('0,1,2,3,4,5,6,7')
  expect(FRAME_CLASSES.filter(c => c.image === undefined).map(c => c.value)).toEqual([0])
  expect(FRAME_TYPES.filter(t => t.image === undefined).map(t => t.value)).toEqual([4])
})

it('gives each class the types MP\'s ValidList does, and none to the classes without', () => {
  expect(typesOfClass(1)).toEqual([0, 1, 2, 3, 4, 5])
  expect(typesOfClass(5)).toEqual([10, 1])
  expect(typesOfClass(6)).toEqual([])
  expect(typesOfClass(undefined)).toEqual([])
})

it('adds the vehicle\'s own class when it is not one of MP\'s', () => {
  expect(classChoices(1)).toHaveLength(8)
  expect(classChoices(undefined)).toHaveLength(8)
  expect(classChoices(12).at(-1)).toEqual({ value: 12, labelKey: 'setup.frame.class.other' })
})
