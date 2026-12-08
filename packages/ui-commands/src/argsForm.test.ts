// The asking dialog's form without its markup: fields from the schema, prefilled, read back, and the registry's checks as
// messages.
import type { ArgsSchema } from '@flight-deck/commands'
import { expect, it } from 'vitest'
import { argsOf, askedFor, fieldProblems, initialFields } from './argsForm'

const SCHEMA: ArgsSchema = {
  altitude: { type: 'number', labelKey: 'alt', unit: 'm', min: 1, max: 120 },
  host: { type: 'string', labelKey: 'host', optional: true },
  fast: { type: 'boolean', labelKey: 'fast' },
  kind: { type: 'enum', labelKey: 'kind', options: [{ value: 'udp', labelKey: 'u' }, { value: 'tcp', labelKey: 't' }] },
}

it('prefills each field from the values given, and starts empty (an enum on its first option) without them', () => {
  expect(initialFields(SCHEMA, {})).toEqual({ altitude: '', host: '', fast: false, kind: '0' })
  expect(initialFields(SCHEMA, { altitude: 20, host: 'here', fast: true, kind: 'tcp' }))
    .toEqual({ altitude: '20', host: 'here', fast: true, kind: '1' })
})

it('leaves an optional enum without a value empty', () => {
  const schema: ArgsSchema = { mode: { type: 'enum', labelKey: 'm', optional: true, options: [{ value: 3, labelKey: 'a' }] } }
  expect(initialFields(schema, {})).toEqual({ mode: '' })
  expect(argsOf(schema, { mode: '' })).toEqual({})
})

it('reads the fields back as arguments, an empty field as a missing one', () => {
  expect(argsOf(SCHEMA, { altitude: ' 12,5 ', host: '', fast: true, kind: '1' }))
    .toEqual({ altitude: 12.5, fast: true, kind: 'tcp' })
  expect(argsOf(SCHEMA, { altitude: '', host: 'x', fast: false, kind: '0' })).toEqual({ host: 'x', fast: false, kind: 'udp' })
})

it('says what is wrong with each field in the interface\'s messages', () => {
  expect(fieldProblems(SCHEMA, { fast: false, kind: 'udp' })).toEqual({ altitude: { key: 'commands.args.missing', params: {} } })
  expect(fieldProblems(SCHEMA, { altitude: Number.NaN, fast: false, kind: 'udp' }).altitude?.key).toBe('commands.args.notNumber')
  expect(fieldProblems(SCHEMA, { altitude: 500, fast: false, kind: 'udp' }).altitude)
    .toEqual({ key: 'commands.args.range', params: { min: 1, max: 120 } })
  expect(fieldProblems(SCHEMA, { altitude: 50, fast: false, kind: 'udp' })).toEqual({})
})

it('names the end of a range that has only a top, and whole numbers and patterns', () => {
  const schema: ArgsSchema = {
    low: { type: 'number', labelKey: 'l', min: 0, integer: true },
    high: { type: 'number', labelKey: 'h', max: 9 },
    code: { type: 'string', labelKey: 'c', pattern: '^[A-Z]+$' },
  }
  expect(fieldProblems(schema, { low: 1, high: 10, code: 'abc' })).toEqual({
    high: { key: 'commands.args.atMost', params: { max: 9 } },
    code: { key: 'commands.args.pattern', params: {} },
  })
  expect(fieldProblems(schema, { low: 1.5, high: 1, code: 'A' }).low?.key).toBe('commands.args.notWhole')
})

it('asks for an argument that depends on another only then', () => {
  const schema: ArgsSchema = {
    kind: { type: 'enum', labelKey: 'k', options: [{ value: 'a', labelKey: 'a' }, { value: 'b', labelKey: 'b' }] },
    of: { type: 'number', labelKey: 'o', when: { arg: 'kind', is: ['b'] } },
  }
  expect([Object.keys(askedFor(schema, { kind: '0' })), Object.keys(askedFor(schema, { kind: '1' }))])
    .toEqual([['kind'], ['kind', 'of']])
})
