// What the User Params page offers to add.
import { expect, it } from 'vitest'
import { OFFERED_MAX, matching } from './userParams'

it('offers the parameters with the text in their name, those that begin with it first, without those chosen', () => {
  const names = ['XRC1_A', 'RC2_MIN', 'RC1_MIN', 'ARMING_CHECK', 'RC1_MAX']
  expect(matching(' rc1', names, ['RC1_MAX'])).toEqual(['RC1_MIN', 'XRC1_A'])
  expect(matching('  ', names, [])).toEqual([])
})

it('offers no more than fit', () => {
  expect(matching('p', Array.from({ length: 50 }, (_, i) => `P${i}`), [])).toHaveLength(OFFERED_MAX)
})
