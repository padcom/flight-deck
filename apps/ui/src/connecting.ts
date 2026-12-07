// What is done about connections without the user's asking: the last one is made again at the start, and a firmware newer than
// the vehicle's is said; both when the settings say so.
import type { FirmwareVehicle, LinkState, LinkTarget } from '@flight-deck/contract'
import { watch } from 'vue'
import type { BackendClient } from './backend/client'
import type { FlightContext } from './commands'
import { CONNECT_DEFAULTS, connect, targetOf } from './commands/link'
import { type SettingsStorage, persisted } from './settings'

/** Where the last connection is kept. */
const KEY = 'flight-deck:last-link'

/** The connections that are made again. */
const KEPT = new Set(['serial', 'udp', 'udpout', 'tcp', 'ws'])

/** A board ArduPilot always has the newest firmware for. */
const BOARD = 'CubeOrange'

/** What a vehicle says of its firmware: a version that was released. */
const BANNER = /^Ardu(?<kind>Copter|Plane|Rover|Sub) V(?<version>\d+\.\d+\.\d+)(?![-\w])/u

/**
 * Reads a kept connection.
 *
 * @param raw the stored value
 * @returns it, or undefined
 */
function readTarget(raw: unknown): LinkTarget | undefined {
  return KEPT.has(String((Object(raw) as { kind?: unknown }).kind)) ? raw as LinkTarget : undefined
}

/**
 * Whether a version is newer than another.
 *
 * @param version the version (`4.6.3`)
 * @param than the other
 * @returns true when it is
 */
export function isNewer(version: string, than: string): boolean {
  const [a, b] = [version, than].map(one => one.split('.').map(Number)) as [number[], number[]]
  const at = a.findIndex((n, i) => n !== (b[i] ?? 0))

  return at >= 0 && a[at]! > (b[at] ?? 0)
}

/**
 * The firmware a vehicle's message says it has.
 *
 * @param text the message
 * @returns the kind of vehicle and the version, or null
 */
export function firmwareOf(text: string): { kind: FirmwareVehicle, version: string } | null {
  const found = BANNER.exec(text)?.groups

  return found === undefined ? null : { kind: found.kind as FirmwareVehicle, version: found.version! }
}

/**
 * Says that there is a newer firmware, when there is.
 *
 * @param ctx the context
 * @param client the backend client
 * @param has what the vehicle has
 */
async function compare(
  ctx: FlightContext, client: Pick<BackendClient, 'request'>, has: NonNullable<ReturnType<typeof firmwareOf>>,
): Promise<void> {
  try {
    const releases = await client.request('firmware.releases', { platform: BOARD, vehicle: has.kind })
    const newest = releases.find(({ official }) => official)
    if (newest !== undefined && isNewer(newest.version, has.version)) {
      const text = ctx.say('flight.toast.newerFirmware', { has: has.version, newest: newest.version })
      ctx.toasts.push({ id: 'firmware.newer', severity: 'info', long: true, text })
    }
  } catch {
    // (the server can't be reached: nothing is said)
  }
}

/**
 * Whether the firmware of the vehicle is compared: a real one's is, when the settings say so.
 *
 * @param ctx the context
 * @returns true when it is
 */
function isReal(ctx: FlightContext): boolean {
  const link = ctx.vehicle.link.value

  return ctx.preferences.settings.checkFirmware.value && 'target' in link && KEPT.has(link.target.kind)
}

/**
 * Says a newer firmware, once for each the vehicles say they have.
 *
 * @param ctx the context
 * @param client the backend client
 * @returns what stops it
 */
function followFirmware(ctx: FlightContext, client: Pick<BackendClient, 'request'>): () => void {
  const compared = new Set<string>()

  return watch(ctx.vehicle.messages, messages => {
    const has = messages.slice(-5).map(({ text }) => firmwareOf(text)).find(one => one !== null)
    const wanted = isReal(ctx) && !compared.has(JSON.stringify(has))
    if (has && wanted) {
      compared.add(JSON.stringify(has))
      void compare(ctx, client, has)
    }
  })
}

/** A connection on the command line: a kind, and where (`udp:14550`, `tcp:192.168.4.1:5760`, `serial:COM3:57600`). */
const ASKED = /^(?<kind>sim|udp|udpout|tcp|serial)(?:(?::(?<host>.+))?:(?<number>\d+))?$/u

/**
 * The connection the command line asks for.
 *
 * @param search the window's query
 * @returns the connection, or null when there is none, or none that can be made
 */
export function askedTarget(search: string): LinkTarget | null {
  const text = new URLSearchParams(search).get('connect') ?? ''
  // (what is none of the kinds may be a WebSocket's address)
  const { kind, host, number } = { kind: 'ws', host: text, number: CONNECT_DEFAULTS.port, ...ASKED.exec(text)?.groups }
  const place = host === undefined ? {} : { host, path: host }

  return targetOf({ kind, port: Number(number), baud: Number(number), ...place })
}

/**
 * Makes the connection there is to be at the start.
 *
 * @param ctx the context
 * @param target the connection, if any
 */
function connectFirst(ctx: FlightContext, target: LinkTarget | null): void {
  if (target !== null) {
    void connect(ctx, target)
  }
}

/**
 * Notes the speed a serial port is used at.
 *
 * @param ctx the context
 * @param link the link
 */
function noteSpeed(ctx: FlightContext, link: LinkState): void {
  if (link.kind === 'connected' && link.target.kind === 'serial') {
    const { portSpeeds } = ctx.preferences
    portSpeeds.value = { ...portSpeeds.value, [link.target.path]: link.target.baud }
  }
}

/**
 * Does what is done about connections.
 *
 * @param ctx the context
 * @param client the backend client
 * @param storage where the last one is kept
 * @param asked the connection the command line asks for
 * @returns what stops it
 */
export function followConnections(
  ctx: FlightContext, client: Pick<BackendClient, 'request'>, storage: SettingsStorage,
  asked?: LinkTarget | null,
): () => void {
  const last = persisted<LinkTarget | null>(storage, KEY, null, readTarget)
  const stops = [
    watch(ctx.vehicle.link, link => {
      last.value = link.kind === 'connected' ? readTarget(link.target) ?? last.value : last.value
      noteSpeed(ctx, link)
    }),
    watch(ctx.preferences.link, settings => void client.request('link.settings', settings), { immediate: true }),
    followFirmware(ctx, client),
  ]
  connectFirst(ctx, asked ?? (ctx.preferences.settings.autoConnect.value ? last.value : null))

  return () => stops.forEach(stop => stop())
}
