// The HUD's tapes: scales of numbers that move past the value in the middle. Pure.

/** How far apart numbers are on the tapes (px): per unit of speed and of altitude, and per degree of the heading. */
export const TAPE_PX = { speed: 8, altitude: 4, heading: 3 }

/** How far apart the marks with a number are. */
export const TAPE_STEP = { speed: 5, altitude: 10, heading: 10 }

/** How far a tape is seen over and under the middle (px). */
export const TAPE_REACH = 90

/** The points of the compass, by tens of degrees. */
const POINTS: Readonly<Record<number, string>> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }

/**
 * The marks of a tape about a value, and a few more, so that it may move before they are made again.
 *
 * @param id which tape
 * @param value the value
 * @returns the marks, from the lowest
 */
export function ticksAbout(id: 'speed' | 'altitude', value: number): number[] {
  const step = TAPE_STEP[id]
  const count = Math.ceil(TAPE_REACH / TAPE_PX[id] / step) + 2
  const middle = Math.round(value / step)

  return Array.from({ length: 2 * count + 1 }, (_, i) => (middle - count + i) * step)
}

/** The marks of the heading's tape: once round, and beyond both ends, so that north is like the rest. */
export const HEADING_TICKS: readonly { at: number, label: string }[] = Array.from({ length: 48 }, (_, i) => {
  const at = (i - 5) * TAPE_STEP.heading
  const degrees = (at + 360) % 360

  return { at, label: POINTS[degrees] ?? String(degrees / 10).padStart(2, '0') }
})

/**
 * How far the moving part of a tape is moved.
 *
 * @param id which tape
 * @param value the value
 * @returns the SVG transform
 */
export function tapeMove(id: 'speed' | 'altitude' | 'heading', value: number): string {
  const by = value * TAPE_PX[id]

  return id === 'heading' ? `translate(${(-by).toFixed(1)} 0)` : `translate(0 ${by.toFixed(1)})`
}

/**
 * A target as near as it can be seen on a tape.
 *
 * @param id which tape
 * @param target the target
 * @param value the value
 * @returns where on the tape its mark goes
 */
export function nearest(id: 'speed' | 'altitude' | 'heading', target: number, value: number): number {
  const reach = TAPE_REACH / TAPE_PX[id]
  const far = id === 'heading' ? ((target - value + 540) % 360) - 180 : target - value

  return value + Math.min(Math.max(far, -reach), reach)
}
