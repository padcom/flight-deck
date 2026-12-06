// Numbers as a person reads them, and as a file keeps them.
import { expect, it } from 'vitest'
import { numberText, rounded, showNumber, textsOf } from './index'

/**
 * The float next to a number's, as a calculation on the vehicle leaves it.
 *
 * @param n the number
 * @returns the float
 */
const nextFloat = (n: number): number => Math.fround(n * (1 + 1.2e-7))

it('leaves out the noise of a float', () => {
  expect(numberText(0.1000000004)).toBe('0.1')
  expect(numberText(0.1 + 0.2)).toBe('0.3')

  for (const n of [0.1, 0.3, 0.135, 0.0036, 14.8, 35.1, -0.7, 1499.9]) {
    expect(numberText(Math.fround(n))).toBe(String(n))
    expect(numberText(nextFloat(n))).toBe(String(n))
  }
  expect(numberText(1499.99995)).toBe('1500')
})

it('keeps the digits that mean something', () => {
  for (const n of [0.1283947, 0.00361234, 0.004512, 12.34567, 101325.4, 0.0001]) {
    expect(numberText(Math.fround(n))).toBe(String(n))
  }
  expect(numberText(16777217)).toBe('16777217')
  expect(numberText(52.23028441, 7)).toBe('52.2302844')
  expect([rounded(-0), Number(numberText(-0.00000001, 7))]).toEqual([0, 0])
  expect(numberText(Number.NaN)).toBe('NaN')
})

it('keeps a file exact', () => {
  const noisy = nextFloat(0.3)
  expect(Math.fround(Number(showNumber(noisy)))).toBe(noisy)
  expect(showNumber(Math.fround(0.1))).toBe('0.1')
})

it('never shows a change as none', () => {
  const [a, noisy] = [Math.fround(0.3), nextFloat(0.3)]
  expect(textsOf(a, Math.fround(0.4))(a)).toBe('0.3')
  expect(textsOf(null, noisy)(noisy)).toBe('0.3')
  expect(textsOf(noisy, noisy)(noisy)).toBe('0.3')
  expect(textsOf(a, noisy)(a)).not.toBe(textsOf(a, noisy)(noisy))
})
