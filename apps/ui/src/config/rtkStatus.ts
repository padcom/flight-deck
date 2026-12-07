// What a base station tells, as Mission Planner's RTK/GPS Inject shows it: where it is, and the satellites of each system. Pure.
import type { RtkState } from '@flight-deck/contract'

/** What a base tells, by the kinds of its messages, and how long one counts (ms). */
const TOLD = [
  { id: 'place', kinds: /^(?:100[56]|4072)$/u, keeps: 20_000 },
  { id: 'gps', kinds: /^(?:100[1-4]|107[1-7])$/u, keeps: 5000 },
  { id: 'glonass', kinds: /^(?:1009|101[0-2]|108[1-7])$/u, keeps: 5000 },
  { id: 'galileo', kinds: /^109[1-7]$/u, keeps: 5000 },
  { id: 'beidou', kinds: /^112[1-7]$/u, keeps: 5000 },
] as const

/** Something a base tells. */
export interface BaseStatus {
  /** What. */
  id: typeof TOLD[number]['id']
  /** Whether it does now. */
  now: boolean
  /** Of how many satellites. */
  satellites: number
}

/**
 * What a base tells now.
 *
 * @param state what came of it
 * @param now the time (ms since 1970)
 * @returns each thing
 */
export function baseStatus(state: Pick<RtkState, 'heard' | 'satellites'>, now: number): BaseStatus[] {
  return TOLD.map(({ id, kinds, keeps }) => {
    const own = Object.keys(state.heard).filter(kind => kinds.test(kind))

    return {
      id,
      now: own.some(kind => now - state.heard[kind]! < keeps),
      satellites: Math.max(0, ...own.map(kind => state.satellites[kind] ?? 0)),
    }
  })
}
