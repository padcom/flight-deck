import { expect, it } from 'vitest'
import { rescaled, scaleNames } from './battery'

it('works out the scale that says what is measured', () => {
  expect(rescaled(10, 12, 12.6)).toBeCloseTo(10.5)
  expect(rescaled(10, 0, 12)).toBeNull()
  expect(rescaled(0, 12, 12)).toBeNull()
  expect(rescaled(10, 12, 0)).toBeNull()
})

it('names the parameters of each battery', () => {
  expect(scaleNames(1)).toEqual({ volts: 'BATT_VOLT_MULT', amps: 'BATT_AMP_PERVLT' })
  expect(scaleNames(2).volts).toBe('BATT2_VOLT_MULT')
})
