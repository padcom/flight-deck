// What Flight Data shows, made from the vehicle's state (the contract's VehicleState): the HUD's input, the marker on the
// map, the Quick view's values. Pure functions of the state and the time, so the screens stay thin and this is tested
// alone. Ages are worked out from `at` (the backend's clock; it runs on the same machine).
import type { LinkState, LinkTarget, VehicleState } from '@flight-deck/contract'
import type { HudInput } from '@flight-deck/ui-instruments'
import type { LatLon, PositionLike } from '@flight-deck/ui-map'

/**
 * How long ago something arrived.
 *
 * @param group a group of the state, if it has arrived
 * @param group.at when it arrived
 * @param now the time now (ms)
 * @returns its age (ms), or undefined
 */
function ageOf(group: { at: number } | null, now: number): number | undefined {
  return group === null ? undefined : Math.max(0, now - group.at)
}

/**
 * A group of the state with its age, made into what the HUD takes.
 *
 * @param group the group, if it has arrived
 * @param now the time now (ms)
 * @param pick what the HUD takes from it
 * @returns the HUD's group with its age, or undefined
 */
function aged<G extends { at: number }, T extends object>(
  group: G | null,
  now: number,
  pick: (g: G) => T,
): (T & { ageMs: number | undefined }) | undefined {
  return group === null ? undefined : { ...pick(group), ageMs: ageOf(group, now) }
}

/**
 * The HUD's input.
 *
 * @param s the vehicle's state
 * @param now the time now (ms)
 * @returns the input
 */
export function hudInputOf(s: VehicleState, now: number): HudInput {
  const hb = s.heartbeat

  return {
    heartbeatAgeMs: ageOf(hb, now) ?? Infinity,
    mode: hb === null ? '' : hb.modeName,
    armed: hb !== null && hb.armed,
    attitude: aged(s.attitude, now, a => ({ roll: a.roll, pitch: a.pitch })),
    speed: aged(s.hud, now, h => ({ groundspeed: h.groundspeed, climb: h.climb, heading: h.heading })),
    position: aged(s.position, now, p => ({ relativeAltitude: p.altRel, heading: p.heading ?? undefined })),
    battery: aged(s.battery, now, b => ({ remaining: b.remaining ?? undefined })),
  }
}

/**
 * The vehicle's position as the map marks it.
 *
 * @param s the vehicle's state
 * @param now the time now (ms)
 * @returns the position, or null
 */
export function positionOf(s: VehicleState, now: number): PositionLike | null {
  const p = s.position
  if (p === null) {
    return null
  }
  const heading = p.heading ?? s.attitude?.yaw

  return { lat: p.lat, lon: p.lon, heading, relativeAltitude: p.altRel, ageMs: now - p.at }
}

/**
 * Home, as the map marks it.
 *
 * @param s the vehicle's state
 * @returns home, or null
 */
export function homeOf(s: VehicleState): LatLon | null {
  return s.home === null ? null : { lat: s.home.lat, lon: s.home.lon }
}

/**
 * The distance between two places on the Earth.
 *
 * @param a a place
 * @param b another
 * @returns metres
 */
export function metresBetween(a: LatLon, b: LatLon): number {
  const rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad
  const dLon = (b.lon - a.lon) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2

  return 2 * 6_371_000 * Math.asin(Math.sqrt(h))
}

/** One value of the Quick view: its label's message key, the value as shown, and its unit's message key. */
export interface QuickValue {
  /** The message key of its label. */
  key: string
  /** The number, or undefined when unknown. */
  value: number | undefined
  /** How many decimals are shown. */
  decimals: number
}

/**
 * The distance from home.
 *
 * @param s the vehicle's state
 * @returns metres, or undefined when the position or home is unknown
 */
function toHome(s: VehicleState): number | undefined {
  const home = homeOf(s)

  return home === null || s.position === null ? undefined : metresBetween(s.position, home)
}

/** How a value of the Quick view is read from the state. */
type QuickRead = (s: VehicleState) => number | null | undefined

/**
 * One row of the Quick view's table.
 *
 * @param key the message key of its label
 * @param decimals how many decimals are shown
 * @param read how it is read from the state
 * @returns the row
 */
function quick(key: string, decimals: number, read: QuickRead): { key: string, decimals: number, read: QuickRead } {
  return { key, decimals, read }
}

const QUICK = [
  quick('flight.quick.latitude', 6, s => s.position?.lat),
  quick('flight.quick.longitude', 6, s => s.position?.lon),
  quick('flight.quick.altitude', 1, s => s.position?.altRel),
  quick('flight.quick.groundspeed', 1, s => s.hud?.groundspeed),
  quick('flight.quick.climb', 1, s => s.hud?.climb),
  quick('flight.quick.toHome', 0, toHome),
  quick('flight.quick.heading', 0, s => s.hud?.heading),
  quick('flight.quick.voltage', 2, s => s.battery?.voltage),
  quick('flight.quick.battery', 0, s => s.battery?.remaining),
  quick('flight.quick.satellites', 0, s => s.gps?.satellites),
]

/**
 * The Quick view's values.
 *
 * @param s the vehicle's state
 * @returns the values, in order
 */
export function quickValues(s: VehicleState): QuickValue[] {
  return QUICK.map(({ key, decimals, read }) => ({ key, decimals, value: read(s) ?? undefined }))
}

/** How each kind of target is named to the user. */
const TARGET_TEXT: { [K in LinkTarget['kind']]: (target: Extract<LinkTarget, { kind: K }>) => string } = {
  sim: () => '',
  udp: target => `UDP ${target.host ?? ''}:${target.port}`,
  udpout: target => `UDP → ${target.host}:${target.port}`,
  tcp: target => `TCP ${target.host}:${target.port}`,
  serial: target => `${target.path} @ ${target.baud}`,
}

/**
 * How a target is named to the user.
 *
 * @param target the target
 * @returns its words (`UDP 0.0.0.0:14550`, `UDP → 192.168.4.1:14550`, `/dev/cu.usbmodem1101 @ 115200`); none for the
 * simulator, whose messages are their own
 */
export function targetText(target: LinkTarget): string {
  return (TARGET_TEXT[target.kind] as (target: LinkTarget) => string)(target)
}

/**
 * A moment as the clock on the wall says it.
 *
 * @param at ms since the epoch
 * @returns `14:03:27`
 */
function clockTime(at: number): string {
  return new Date(at).toLocaleTimeString('en-GB')
}

/** The parameters of each kind of link's message. */
const LINK_PARAMS: { [K in LinkState['kind']]: (link: Extract<LinkState, { kind: K }>) => Record<string, string | number> } = {
  disconnected: () => ({}),
  connecting: link => ({ target: targetText(link.target) }),
  connected: link => ({ target: targetText(link.target), system: link.system }),
  lost: link => ({ target: targetText(link.target), system: link.system, since: clockTime(link.since) }),
  failed: link => ({ target: targetText(link.target), error: link.error }),
}

/**
 * The parameters of the message that says how the link is.
 *
 * @param link the link
 * @returns the target's words, the vehicle's system id and the error, as far as the link has them
 */
export function linkParams(link: LinkState): Record<string, string | number> {
  const params = LINK_PARAMS[link.kind] as (link: LinkState) => Record<string, string | number>

  return params(link)
}

/**
 * The link's kind as its message says it: a connection that ended by itself is told apart from one that was not made.
 *
 * @param link the link
 * @returns its kind, or `ended`
 */
function kindOf(link: LinkState): string {
  return link.kind === 'failed' && link.ended === true ? 'ended' : link.kind
}

/**
 * The message key that says how the link is.
 *
 * @param link the link
 * @returns the key
 */
export function linkKey(link: LinkState): string {
  const sim = link.kind !== 'disconnected' && link.target.kind === 'sim'

  return `flight.link.${kindOf(link)}${sim ? 'Sim' : ''}`
}

/** MAV_SEVERITY's names, 0 … 7: the message keys of a message's severity are `flight.severity.<name>`. */
const SEVERITIES = ['emergency', 'alert', 'critical', 'error', 'warning', 'notice', 'info', 'debug'] as const

/** How a message's severity is shown: its words, and the tone of its badge. */
export interface SeverityLook {
  /** The message key of its name. */
  key: string
  /** The badge's tone. */
  tone: 'neutral' | 'info' | 'warn' | 'error'
}

/**
 * How a severity is shown: errors and worse in red, warnings in amber, notices and information plainly.
 *
 * @param severity MAV_SEVERITY (0 emergency … 7 debug)
 * @returns its look
 */
export function severityOf(severity: number): SeverityLook {
  const name = SEVERITIES[Math.min(Math.max(Math.trunc(severity), 0), 7)] ?? 'debug'
  const tones = { error: severity <= 3, warn: severity === 4, info: severity === 5 || severity === 6 }
  const tone = (Object.keys(tones) as (keyof typeof tones)[]).find(t => tones[t]) ?? 'neutral'

  return { key: `flight.severity.${name}`, tone }
}
