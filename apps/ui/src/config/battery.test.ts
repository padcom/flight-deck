import { expect, it } from 'vitest'
import { POWER_MODULES, nameOfScale, rescaled, scaleNames } from './battery'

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

it('names the power module whose scales the vehicle has', () => {
  expect(nameOfScale(POWER_MODULES, { volts: Math.fround(18.182), amps: Math.fround(36.364) })).toBe('Holybro Power Module')
  expect(nameOfScale(POWER_MODULES, { volts: 18.182, amps: 1 })).toBe('')
  expect(nameOfScale(POWER_MODULES, { volts: null, amps: null })).toBe('')
})
