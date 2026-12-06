import { expect, it } from 'vitest'
import { plainNumber } from './plainNumber'

it('a decimal comma typed by a person: is a decimal point when it is the only comma and there is no point: "0,5" is 0.5', () => {
  const typed = [plainNumber('0,5'), plainNumber(' -2,25 '), plainNumber('10,'), plainNumber(',5')]

  expect(typed).toEqual(['0.5', '-2.25', '10.', '.5'])
})

it('is left as it is when it cannot be a decimal comma, so the text is still not a number', () => {
  expect([plainNumber('1,500.5'), plainNumber('1,2,3'), plainNumber('1.5')]).toEqual(['1,500.5', '1,2,3', '1.5'])
  expect(Number.isNaN(Number(plainNumber('1,2,3')))).toBe(true)
  expect(Number.isNaN(Number(plainNumber('1,500.5')))).toBe(true)
})

it('a decimal comma typed by a person: is not guessed when exactly three digits follow it, and is when fewer or more do', () => {
  const typed = [plainNumber('1,500'), plainNumber('0,125'), plainNumber('0,12'), plainNumber('0,1234')]

  expect(typed).toEqual(['1,500', '0,125', '0.12', '0.1234'])
  expect(Number.isNaN(Number(plainNumber('1,500')))).toBe(true)
})
