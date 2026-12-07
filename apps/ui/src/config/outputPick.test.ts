import { expect, it } from 'vitest'
import { outputsOf, picked } from './outputPick'

const VALUES: Record<string, number> = { SERVO1_FUNCTION: 33, SERVO5_FUNCTION: 27, SERVO6_FUNCTION: 0 }
const valueOf = (name: string) => VALUES[name]

it('gives a function to an output, and takes it from the one that had it', () => {
  expect(outputsOf(valueOf)).toEqual([1, 5, 6])
  expect(picked(27, 6, valueOf)).toEqual([['SERVO5_FUNCTION', 0], ['SERVO6_FUNCTION', 27]])
  expect(picked(27, 0, valueOf)).toEqual([['SERVO5_FUNCTION', 0]])
})
