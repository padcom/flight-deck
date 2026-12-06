import { expect, it } from 'vitest'
import { validateArgs } from './validate'

it('checks a number against either end of its range, or both', () => {
  const schema = {
    low: { type: 'number', labelKey: 'l', min: 1 },
    high: { type: 'number', labelKey: 'h', max: 10 },
    both: { type: 'number', labelKey: 'b', min: 1, max: 10, integer: true },
  } as const
  expect(validateArgs(schema, { low: 1, high: 10, both: 5 })).toEqual([])
  expect(validateArgs(schema, { low: 0, high: 11, both: 11 }))
    .toEqual(['low: out of range', 'high: out of range', 'both: out of range'])
  expect(validateArgs(schema, { low: Number.NaN, high: 1, both: 1.5 })).toEqual(['low: not a number', 'both: not a whole number'])
})

it('checks text, yes-or-no and choices, and names what is missing or unknown', () => {
  const schema = {
    name: { type: 'string', labelKey: 'n', pattern: '^[A-Z_]+$' },
    on: { type: 'boolean', labelKey: 'o', optional: true },
    kind: { type: 'enum', labelKey: 'k', options: [{ value: 'udp', labelKey: 'u' }] },
  } as const
  expect(validateArgs(schema, { name: 'ARMING_CHECK', kind: 'udp' })).toEqual([])
  const wrong = { name: 'x', on: 1 as unknown as boolean, kind: 'tcp', extra: 1 }
  expect(validateArgs(schema, wrong)).toEqual([
    'name: not in the expected form',
    'on: not yes or no',
    'kind: not one of the choices',
    'extra: not an argument of this command',
  ])
  expect(validateArgs(schema, {})).toEqual(['name: missing', 'kind: missing'])
})
