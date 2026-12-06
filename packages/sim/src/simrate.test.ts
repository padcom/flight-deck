// The scripted roll rate of the simulated autopilot (simrate.ts): the desired rate is a square wave, and the actual rate
// is the response of a second-order system to each step, with the overshoot and the rise time that the file says,
// because a ground station measures them.
import { expect, it } from 'vitest'
import { DAMPING, NATURAL_RAD_S, OVERSHOOT, RATE_STEP, STEP_PERIOD_MS, actualRate, desiredRate } from './simrate'

/**
 * Whether two numbers are within a tolerance.
 *
 * @param a one
 * @param b the other
 * @param tolerance how far apart they may be
 * @returns true when they are close
 */
function near(a: number, b: number, tolerance: number): boolean {
  return Math.abs(a - b) <= tolerance
}

it('is a square wave for the desired rate', () => {
  expect(desiredRate(0)).toBe(0.0)
  expect(desiredRate(STEP_PERIOD_MS - 1)).toBe(0.0)
  expect(desiredRate(STEP_PERIOD_MS)).toBe(RATE_STEP)
  expect(desiredRate(2 * STEP_PERIOD_MS - 1)).toBe(RATE_STEP)
  expect(desiredRate(2 * STEP_PERIOD_MS)).toBe(0.0)
  expect(desiredRate(3 * STEP_PERIOD_MS)).toBe(RATE_STEP)
  expect(desiredRate(-5)).toBe(0.0)
})

it('starts at rest and settles on the desired rate', () => {
  expect(actualRate(0)).toBe(0.0)
  expect(actualRate(-1)).toBe(0.0)
  // 1.9 s into the step the response has settled
  expect(near(actualRate(STEP_PERIOD_MS + 1900), RATE_STEP, 0.0005)).toBe(true)
  // and back down on the falling edge
  expect(near(actualRate(2 * STEP_PERIOD_MS + 1900), 0.0, 0.0005)).toBe(true)
})

it('overshoots as the file says, up and down', () => {
  let top = 0.0
  let bottom = 0.0
  for (let ms = STEP_PERIOD_MS; ms < 2 * STEP_PERIOD_MS; ms++) {
    top = Math.max(top, actualRate(ms))
  }

  for (let ms = 2 * STEP_PERIOD_MS; ms < 3 * STEP_PERIOD_MS; ms++) {
    bottom = Math.min(bottom, actualRate(ms))
  }
  expect(near(top, RATE_STEP * (1.0 + OVERSHOOT), 0.002)).toBe(true)
  // the same on the way down: it undershoots zero by the same fraction of the step
  expect(near(bottom, -RATE_STEP * OVERSHOOT, 0.002)).toBe(true)
})

/**
 * The first time from the rising edge at which the actual rate reaches `fraction` of the step.
 *
 * @param fraction the fraction of the step
 * @returns the time (ms since boot), -1 when it never does in the first 500 ms
 */
function reaches(fraction: number): number {
  for (let ms = STEP_PERIOD_MS; ms < STEP_PERIOD_MS + 500; ms++) {
    if (actualRate(ms) / RATE_STEP >= fraction) {
      return ms
    }
  }

  return -1
}

it('rises in about an eighth of a second', () => {
  // 10 % to 90 % of the step, as the second-order response with these numbers gives it
  const rise = (reaches(0.9) - reaches(0.1)) / 1000.0
  expect(rise > 0.09 && rise < 0.14).toBe(true)
  expect(DAMPING).toBe(0.5)
  expect(NATURAL_RAD_S).toBe(15.0)
})
