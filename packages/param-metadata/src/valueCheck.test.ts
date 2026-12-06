import { expect, it } from 'vitest'
import { textProblem, typeProblem } from './valueCheck'

const INT8 = { kind: 'int', type: 'INT8' }
const REAL32 = { kind: 'real', type: 'REAL32' }

it('says a value out of an integer type\'s range, and one a float cannot hold exactly', () => {
  expect(typeProblem(INT8, 127.4)).toBeNull()
  expect(typeProblem(INT8, 128)).toEqual({ code: 'range', type: 'INT8', min: -128, max: 127 })
  expect(typeProblem({ kind: 'int', type: 'INT32' }, 16_777_217)).toEqual({ code: 'notExact', value: 16_777_217 })
  expect(typeProblem({ kind: 'int', type: 'INT64' }, 2)).toBeNull()
})

it('says a value too large for a REAL32, and nothing of a REAL64', () => {
  expect(typeProblem(REAL32, 1e40)).toEqual({ code: 'tooLarge' })
  expect(typeProblem(REAL32, 0.1)).toBeNull()
  expect(typeProblem({ kind: 'real', type: 'REAL64' }, 1e40)).toBeNull()
})

it('says a text that is not a number, and one that could be a decimal or a thousands group', () => {
  expect(textProblem(REAL32, 'abc')).toEqual({ code: 'number' })
  expect(textProblem(REAL32, ' 1,500 ')).toEqual({ code: 'ambiguous', text: '1,500' })
  expect(textProblem(INT8, '12')).toBeNull()
  expect(textProblem(INT8, '300')).toMatchObject({ code: 'range' })
})
