// The roll rate of the simulated autopilot, when it is asked to script one (`SimulatedAutopilot.rateScript`): what
// ArduPilot's rate controller is asked for (ATTITUDE_TARGET's body roll rate: the DESIRED rate) and what the vehicle does
// about it (ATTITUDE's roll speed: the ACTUAL rate). So a ground station that draws the two, and measures the step between
// them, has something known to measure.
//
// The desired rate is a square wave: 0 rad/s, then `RATE_STEP` rad/s for `STEP_PERIOD_MS`, then 0 again, and so on (a
// step every `STEP_PERIOD_MS`, up and down). The actual rate is the response of a second-order system to each step, from
// the rate it had at the edge: a natural frequency of `NATURAL_RAD_S` and a damping of `DAMPING`, which overshoots by
// `OVERSHOOT` (a fraction of the step) and rises (10 % to 90 %) in about 0.11 s. The numbers are written down because a
// test measures them. There is no noise: a test that wants noise adds it to what it reads.

/** The size of the step (rad/s). */
export const RATE_STEP = 1.0

/** How long the desired rate stays at each of its two values (ms). */
export const STEP_PERIOD_MS = 2000

/** The natural frequency of the response of the actual rate to a step (rad/s). */
export const NATURAL_RAD_S = 15.0

/** The damping ratio of the response of the actual rate to a step. */
export const DAMPING = 0.5

/** How far the actual rate overshoots a step, as a fraction of the step: exp(-pi * damping / sqrt(1 - damping^2)). */
export const OVERSHOOT = 0.1630

/**
 * The desired roll rate (rad/s) `ms` after the vehicle booted: 0 for the first period, `RATE_STEP` for the second, and
 * so on.
 *
 * @param ms the time since boot (ms)
 * @returns the desired rate (rad/s)
 */
export function desiredRate(ms: number): number {
  return ms >= 0 && Math.floor(ms / STEP_PERIOD_MS) % 2 === 1 ? RATE_STEP : 0.0
}

/**
 * The response of the second-order system to a unit step, `seconds` after it.
 *
 * @param seconds the time since the step (s)
 * @returns the response (0 to about 1 + OVERSHOOT)
 */
function stepResponse(seconds: number): number {
  const root = Math.sqrt(1.0 - DAMPING * DAMPING)
  const wd = NATURAL_RAD_S * root
  const decay = Math.exp(-DAMPING * NATURAL_RAD_S * seconds)

  return 1.0 - decay * (Math.cos(wd * seconds) + (DAMPING / root) * Math.sin(wd * seconds))
}

/**
 * The actual roll rate (rad/s) `ms` after the vehicle booted: the response to the last step of the desired rate, from
 * where the rate was.
 *
 * @param ms the time since boot (ms)
 * @returns the actual rate (rad/s)
 */
export function actualRate(ms: number): number {
  if (ms < 0) {
    return 0.0
  }
  const edge = Math.floor(ms / STEP_PERIOD_MS) * STEP_PERIOD_MS
  const now = desiredRate(ms)
  const before = edge === 0 ? 0.0 : desiredRate(edge - 1)

  return before + (now - before) * stepResponse((ms - edge) / 1000.0)
}
