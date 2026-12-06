// What the compass calibration page shows (Mission Planner's ConfigHWCompass2, its Onboard Mag Calibration): each compass's
// progress and, once it is done, its report in words: the fitness (MP: lower is better), the offsets, and an orientation the
// calibration would change (kept by the accept when the vehicle's COMPASS_AUTO_ROT says so).
import type { CompassCalCompass } from '@flight-deck/contract'

/** A compass's report, as the page writes it. */
export interface ReportRow {
  /** The compass, from 1. */
  number: number
  /** Whether it succeeded. */
  ok: boolean
  /** The calibrator's state (`SUCCESS`, `FAILED_RADIUS` …). */
  status: string
  /** The fitness, one decimal. */
  fitness: string
  /** The offsets, whole numbers, `x, y, z`. */
  offsets: string
  /** The orientation found, when it is not the one there was (`old → new`), else null. */
  orientation: string | null
}

/**
 * The report of a compass in words, or null while it has none.
 *
 * @param compass the compass
 * @returns the row, or null
 */
export function reportRow(compass: CompassCalCompass): ReportRow | null {
  const r = compass.report
  if (r === null) {
    return null
  }
  const moved = r.newOrientation !== r.oldOrientation

  return {
    number: compass.id + 1,
    ok: r.ok,
    status: r.status,
    fitness: r.fitness.toFixed(1),
    offsets: r.offsets.map(v => Math.round(v)).join(', '),
    orientation: moved ? `${r.oldOrientation} → ${r.newOrientation}` : null,
  }
}

/**
 * How far a compass is, from 0 to 1.
 *
 * @param compass the compass
 * @returns the fraction
 */
export function compassProgress(compass: CompassCalCompass): number {
  return Math.min(Math.max(compass.pct, 0), 100) / 100
}
