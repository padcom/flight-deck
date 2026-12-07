// Septentrio and Unicore GPS receivers as the base station of RTK: the commands (texts) that make them one, as Mission Planner's
// Septentrio.cs and Unicore.cs have them. Nothing is saved in them, and their speed is kept.
import type { RtkBase, RtkMessages } from '@flight-deck/contract'
import { ALL_MESSAGES, msmOf } from './msm'

/** The ports a Septentrio may be connected by: which of them this is, it is not asked. */
const PORTS = 'USB1+USB2+COM1+COM2'

/** What a Septentrio tells besides the satellites: where it is, and what it is. */
const SEPTENTRIO = [1006, 1033, 1230]

/** The same of a Unicore. */
const UNICORE = [1006, 1033]

/**
 * A place, as the receivers want it.
 *
 * @param base the place
 * @param gap what is between the numbers
 * @returns the text
 */
function placed(base: RtkBase & { kind: 'fixed' }, gap: string): string {
  return [base.lat.toFixed(9), base.lon.toFixed(9), base.alt.toFixed(4)].join(gap)
}

/**
 * The commands that make a Septentrio a base. It finds out by itself when it knows where it is.
 *
 * @param base what it is to be
 * @param messages what it tells of the satellites
 * @param messages.systems of which systems
 * @returns the commands
 */
export function septentrioSetup(base: RtkBase, { systems }: RtkMessages = ALL_MESSAGES): string[] {
  const where = base.kind === 'survey'
    ? ['setPVTMode,Static,All,Auto']
    : [`setStaticPosGeodetic,Geodetic1,${placed(base, ',')},WGS84`, 'setPVTMode,Static,All,Geodetic1']

  return [
    ...where,
    `setDataInOut,${PORTS},Auto,+RTCMv3`,
    'setRTCMv3Interval,MSM4+RTCM1005|6+RTCM1033+RTCM1230,1.0',
    `setRTCMv3Output,${PORTS},${[...SEPTENTRIO, ...msmOf(systems, 4)].map(kind => `RTCM${kind}`).join('+')}`,
  ]
}

/**
 * The commands that make a Unicore a base. What it tells goes to the port the commands come from.
 *
 * @param base what it is to be
 * @param messages what it tells of the satellites
 * @param messages.systems of which systems
 * @returns the commands
 */
export function unicoreSetup(base: RtkBase, { systems }: RtkMessages = ALL_MESSAGES): string[] {
  const mode = base.kind === 'survey'
    ? `mode base time ${Math.round(base.seconds)} ${base.accuracy} ${(base.accuracy * 1.25).toFixed(1)}`
    : `mode base ${placed(base, ' ')}`

  return [mode, ...[...UNICORE, ...msmOf(systems, 4)].map(kind => `rtcm${kind} 1`)]
}
