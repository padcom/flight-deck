// The messages a base tells of the satellites it sees (RTCM's multiple signal messages): which of them, by their numbers.
import type { RtkMessages, RtkSystem } from '@flight-deck/contract'

/** Where the messages of each system begin. */
const SYSTEMS: Readonly<Record<RtkSystem, number>> = { gps: 1070, glonass: 1080, galileo: 1090, beidou: 1120 }

/** Those a base tells when nothing else is said. */
export const ALL_MESSAGES: RtkMessages = { systems: ['gps', 'glonass', 'galileo', 'beidou'], short: false }

/**
 * The messages of some systems.
 *
 * @param systems the systems
 * @param kind which of their messages (4, or 7, which is longer)
 * @returns their numbers
 */
export function msmOf(systems: readonly RtkSystem[], kind: 4 | 7): number[] {
  return systems.map(system => SYSTEMS[system] + kind)
}

/**
 * What is wanted of every message there is.
 *
 * @param messages what is wanted
 * @returns each with whether it is wanted
 */
export function msmChoice(messages: RtkMessages): [kind: number, wanted: boolean][] {
  const wanted = new Set(msmOf(messages.systems, messages.short ? 4 : 7))

  return ([4, 7] as const).flatMap(kind => msmOf(ALL_MESSAGES.systems, kind)).map(kind => [kind, wanted.has(kind)])
}
