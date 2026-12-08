// What a rehearsal of a mission says: where the simulated vehicle was that it should not have been, how low it came, what it did
// not do, and what it warned of.
import type { RehearsalKind, RehearsalPoint, RehearsalState } from '@flight-deck/contract'
import { type Bounds, type Duration, type PlanItem, type Position, flownWrongs, isFlyTo } from '@flight-deck/mission'

/** What a rehearsal is judged by: as it was when it began. */
export interface RehearsalBasis {
  /** The vehicle. */
  kind: RehearsalKind
  /** The mission. */
  items: readonly PlanItem[]
  /** Where it may be. */
  bounds: Bounds
  /** Where it began. */
  home: Position
  /** How low over the ground it may come (m). */
  low: number
  /** How long it was thought to take. */
  estimate: Duration
  /** Whether the vehicle's own parameters were used. */
  own: boolean
}

/** A rehearsal, as far as it is. */
export interface RehearsalRun extends RehearsalState {
  /** What it is judged by. */
  basis: RehearsalBasis
}

/** How high the ground is. */
export interface Grounds {
  /** At home (m above the sea; null: not known). */
  home: number | null
  /** At each place. */
  places: readonly (number | null)[]
}

/** One thing a rehearsal says. */
export interface Finding {
  /** An error should be put right; a warning is worth a look; a note says how it was. */
  level: 'error' | 'warning' | 'note'
  /** The message `rehearsal.found.<key>`. */
  key: string
  /** What fills it in. */
  params: Record<string, unknown>
  /** Where it was, if anywhere. */
  at: Position | null
}

/** MAV_CMD_NAV_RETURN_TO_LAUNCH. */
const RETURN = 20

/** The takeoffs and the landings (MAV_CMD_NAV_LAND, _TAKEOFF, _VTOL_TAKEOFF, _VTOL_LAND). */
const NEAR_GROUND = new Set([21, 22, 84, 85])

/** The vehicles that fly. */
const FLIERS: ReadonlySet<RehearsalKind> = new Set(['copter', 'plane', 'quadplane'])

/** A flight that takes as much longer than it was thought to is worth a look. */
const LONGER = 1.2
const LONGER_S = 30

/**
 * Where it was that it should not have been.
 *
 * @param run the rehearsal
 * @returns the findings
 */
function boundFindings(run: RehearsalRun): Finding[] {
  const { points, basis } = run

  return flownWrongs(points, basis.bounds).map(({ key, params = {}, at }) => ({ level: 'error', key, params, at }))
}

/** A place, and how high over the ground it is (m). */
interface Over {
  /** The place. */
  point: RehearsalPoint
  /** How high. */
  height: number
}

/**
 * How high over the ground it was, where the ground is known.
 *
 * @param points where it was
 * @param grounds how high the ground is
 * @returns the heights
 */
function heightsOver(points: readonly RehearsalPoint[], grounds: Grounds): Over[] {
  const { home, places } = grounds

  return points.map((point, i) => ({ point, ground: places[i] ?? null }))
    .filter(({ ground }) => home !== null && ground !== null)
    .map(({ point, ground }) => ({ point, height: point.alt + home! - ground! }))
}

/**
 * Whether it was taking off or landing.
 *
 * @param point where it was
 * @param items its mission
 * @returns true when it was
 */
function isNearGround(point: RehearsalPoint, items: readonly PlanItem[]): boolean {
  return NEAR_GROUND.has(Number(items[point.wp - 1]?.command))
}

/**
 * Whether it was on its way home, where it lands.
 *
 * @param point where it was
 * @param items its mission
 * @returns true when it was
 */
function isReturning(point: RehearsalPoint, items: readonly PlanItem[]): boolean {
  return point.mode !== 'AUTO' || items[point.wp - 1]?.command === RETURN
}

/**
 * What the lowest place says.
 *
 * @param lowest the place
 * @param limit how low it may be (m)
 * @returns the finding
 */
function heightFinding(lowest: Over, limit: number): Finding {
  const { point: at, height } = lowest
  const params = { height: Math.round(height), depth: Math.round(-height), limit }
  const bad = height <= 0 ? 'hit' : 'low'

  return height < limit ? { level: 'error', key: bad, params, at } : { level: 'note', key: 'lowest', params, at }
}

/**
 * How low it came between its climb and its descent.
 *
 * @param run the rehearsal
 * @param grounds how high the ground is
 * @returns one finding
 */
function lowFinding(run: RehearsalRun, grounds: Grounds): Finding {
  const { points, basis: { items, low: limit } } = run
  const heights = heightsOver(points, grounds)
  if (heights.length === 0) {
    return { level: 'note', key: 'noGround', params: {}, at: null }
  }
  const high = heights.map(({ height }) => height >= limit)
  const [first, last] = [high.indexOf(true), high.lastIndexOf(true)]
  const cruise = heights.filter(({ point }, i) => (
    [first >= 0, i >= first, !isNearGround(point, items), [i <= last, !isReturning(point, items)].includes(true)].every(Boolean)
  ))
  if (cruise.length === 0) {
    return { level: 'warning', key: 'neverHigh', params: { limit }, at: null }
  }

  return heightFinding(cruise.reduce((a, b) => (b.height < a.height ? b : a)), limit)
}

/**
 * Where it left AUTO before its mission was over.
 *
 * @param run the rehearsal
 * @returns none or one finding
 */
function modeFindings(run: RehearsalRun): Finding[] {
  const { points, basis: { items } } = run
  const begun = points.findIndex(({ mode }) => mode === 'AUTO')
  const left = points.slice(begun).filter(() => begun >= 0).find(({ mode, wp }) => (
    [mode !== 'AUTO', wp < items.length, items[wp - 1]?.command !== RETURN].every(Boolean)
  ))

  return left === undefined ? [] : [{ level: 'error', key: 'mode', params: { mode: left.mode, number: left.wp }, at: left }]
}

/**
 * What it did not do.
 *
 * @param run the rehearsal
 * @returns the findings
 */
function undoneFindings(run: RehearsalRun): Finding[] {
  const { points, stage, end, basis: { items } } = run
  const last = items.findLastIndex(item => [isFlyTo(item), item.command === RETURN].includes(true)) + 1
  const number = points.reduce((most, { wp }) => Math.max(most, wp), 0)
  const found: Record<string, boolean> = { notReached: stage === 'done' && number < last, long: end === 'long' }

  return Object.keys(found).filter(key => found[key])
    .map(key => ({ level: 'error', key, params: { number, count: items.length }, at: null }))
}

/**
 * Whether it took longer than it was thought to.
 *
 * @param run the rehearsal
 * @returns none or one finding
 */
function timeFindings(run: RehearsalRun): Finding[] {
  const { time = 0, basis: { estimate } } = run
  const longer = !estimate.endless && time > estimate.seconds * LONGER + LONGER_S

  return longer ? [{ level: 'warning', key: 'slow', params: { flown: time, estimate: estimate.seconds }, at: null }] : []
}

/**
 * What a rehearsal says.
 *
 * @param run the rehearsal
 * @param grounds how high the ground is at its points
 * @returns the findings, the worst first
 */
export function findingsOf(run: RehearsalRun, grounds: Grounds): Finding[] {
  const said = [...new Set(run.said)].map((text): Finding => ({ level: 'warning', key: 'said', params: { text }, at: null }))
  const found: Finding[] = [
    ...modeFindings(run),
    ...undoneFindings(run),
    ...boundFindings(run),
    ...FLIERS.has(run.basis.kind) ? [lowFinding(run, grounds)] : [],
    ...timeFindings(run),
    ...said,
    ...run.basis.own ? [] : [{ level: 'note' as const, key: 'notOwn', params: {}, at: null }],
  ]

  return (['error', 'warning', 'note'] as const).flatMap(level => found.filter(one => one.level === level))
}
