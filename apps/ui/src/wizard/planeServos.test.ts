import { expect, it } from 'vitest'
import { type ServoChoice, functionsFor, outputsOf, servoValues, tiltable, twice } from './planeServos'

/**
 * A vehicle's values.
 *
 * @param values them
 * @returns what reads them
 */
const vehicle = (values: Record<string, number>) => (name: string): number | undefined => values[name]

/** A plane's outputs and their travels, of every output it has. */
/**
 * The values of a vehicle's first outputs, all 1.
 *
 * @param count how many
 * @returns them
 */
const outputs = (count: number): Record<string, number> => Object.fromEntries(Array.from({ length: count }, (_, i) => i + 1)
  .flatMap(n => ['FUNCTION', 'MIN', 'TRIM', 'MAX', 'REVERSED'].map(field => [`SERVO${n}_${field}`, 1])))
const PLANE = vehicle(outputs(16))

const CHOICE: ServoChoice = {
  functions: [4, 19, 70, 21], travels: ['safe', 'default', 'safe', 'default'], tilting: [], single: 'tailsitter',
}

it('offers a plane\'s functions, a QuadPlane\'s too, and keeps the one an output has', () => {
  expect(functionsFor(false, 0)).not.toContain(33)
  expect(functionsFor(true, 0)).toEqual(expect.arrayContaining([33, 41]))
  expect(functionsFor(false, 10).at(-1)).toBe(10)
})

it('has 16 outputs, and a higher one that has a function', () => {
  const read = vehicle({ SERVO1_FUNCTION: 4, SERVO16_FUNCTION: 0, SERVO17_FUNCTION: 0, SERVO18_FUNCTION: 33 })
  expect(outputsOf(read)).toEqual([1, 16, 18])
})

it('sets each used output\'s function, travel and direction; a throttle goes from 1000 to 2000', () => {
  const values = servoValues(CHOICE, [1, 2, 3, 4, 5], PLANE)
  expect(values).toMatchObject({
    SERVO1_FUNCTION: 4, SERVO1_MIN: 1400, SERVO1_TRIM: 1500, SERVO1_MAX: 1600, SERVO1_REVERSED: 0,
    SERVO2_MIN: 1100, SERVO3_FUNCTION: 70, SERVO3_MIN: 1000, SERVO3_TRIM: 1000, SERVO3_MAX: 2000, SERVO5_FUNCTION: 0,
  })
  expect(values).not.toHaveProperty('SERVO5_MIN')
  expect(values).not.toHaveProperty('Q_TILT_ENABLE')
})

it('says which motor is on more than one output', () => {
  expect(twice([33, 34, 33, 70, 0])).toEqual([{ fn: 33, outputs: [1, 3] }])
})

it('tilts the motors chosen, but a tricopter\'s tail servo, which has a servo\'s travel', () => {
  const tri = vehicle({ ...outputs(3), Q_ENABLE: 1, Q_FRAME_CLASS: 7, Q_TILT_ENABLE: 0, Q_TILT_MASK: 0 })
  expect(tiltable([33, 34, 39, 41], 7)).toEqual([1, 2])
  const choice: ServoChoice = {
    ...CHOICE, functions: [33, 39, 41], travels: ['default', 'safe', 'default'], tilting: [1, 2],
  }
  const values = servoValues(choice, [1, 2, 3], tri)
  expect(values).toMatchObject({ SERVO1_MIN: 1000, SERVO2_MIN: 1400, Q_TILT_ENABLE: 1, Q_TILT_MASK: 3 })
})

it('makes a single or dual motor frame a tailsitter or a bicopter, never both', () => {
  const tilt = { Q_TILT_ENABLE: 1, Q_TILT_TYPE: 0, Q_TILT_MASK: 0 }
  const single = vehicle({ Q_ENABLE: 1, Q_FRAME_CLASS: 10, Q_TAILSIT_ENABLE: 0, ...tilt })
  expect(servoValues({ ...CHOICE, functions: [], single: 'tailsitter' }, [], single))
    .toEqual({ Q_TAILSIT_ENABLE: 1, Q_TILT_ENABLE: 0 })
  expect(servoValues({ ...CHOICE, functions: [], tilting: [1, 2], single: 'bicopter' }, [], single))
    .toEqual({ Q_TILT_TYPE: 3, Q_TILT_MASK: 3 })
})

it('leaves out what the vehicle already has', () => {
  const read = (name: string): number | undefined => ({ SERVO1_FUNCTION: 4, SERVO1_MIN: 1400, SERVO1_TRIM: 1500 })[name]
  expect(servoValues({ ...CHOICE, functions: [4], travels: ['safe'] }, [1], read)).toEqual({})
})
