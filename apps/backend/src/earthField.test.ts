// The Earth's magnetic field, and the ready-made functions over it.
import { expect, it } from 'vitest'
import { FIELD_FUNCTIONS, declination, earthField } from './earthField'

it('knows the field at a place', () => {
  // Canberra, as ArduPilot's simulator has it (12°E, 66° up, 0.57 gauss).
  const [north, east, down] = earthField(-35.363, 149.165)
  expect(declination(-35.363, 149.165)).toBeCloseTo(12.7, 0)
  expect(Math.hypot(north, east, down)).toBeGreaterThan(0.55)
  expect([Math.round(Math.atan2(east, north) * 180 / Math.PI), down < -0.48]).toEqual([13, true])
  expect(earthField(91, 0)[0]).toBeNaN()
  expect(earthField(90, 180).every(Number.isFinite)).toBe(true)
})

it('tells what a compass should measure', () => {
  const [north, east, down] = earthField(52, 21)
  const along = (attitude: number[]): number[] => (
    ['expectedX', 'expectedY', 'expectedZ'].map(name => FIELD_FUNCTIONS[name]![1](52, 21, ...attitude)))
  const near = (a: number[], b: number[]): void => a.forEach((value, i) => expect(value).toBeCloseTo(b[i]!))
  near(along([0, 0, 0]), [north, east, down])
  near(along([0, 0, 90]), [east, -north, down])
  near(along([180, 0, 0]), [north, -east, -down])
})
