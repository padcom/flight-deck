// ArduPilot's parameter metadata, translated from Drone Configurator's apps/backend/metadata.pi (MIT, same author):
// `params.metadata` downloads the definitions of a kind of vehicle and firmware version from ArduPilot's server, keeps them
// on disk, and gives the UI their text (the UI reads them with @flight-deck/param-metadata). The data set is GPL, so it is
// never part of the application: it is fetched at run time, and kept only in the user's cache folder.
//
// The server (autotest.ardupilot.org/Parameters/) has, for each kind of vehicle, the latest definitions as `apm.pdef.json`
// (`ArduCopter/`, `ArduPlane/`, `APMrover2/`, `ArduSub/`, `AntennaTracker/`, `Blimp/`) and, for each released version, the
// definitions of that version as `apm.pdef.xml` (`versioned/Copter/stable-4.7.1/`; Blimp has none). The exact version is
// preferred; a version the server has no file for gives the latest, and the answer says so (`version` null).
//
// The cache is `<cache>/metadata/<kind>-<version>.xml` or `<kind>-latest.json`, each with a `.meta` (when it came, and its
// size in bytes). A name is made ONLY from the kind (a fixed set) and a version that was checked (three numbers), so nothing
// from outside becomes part of a path. A released version's file never changes and is kept for good; the latest is asked for
// again after 7 days, and a stale one is given when the server cannot be reached. An entry whose size is not what its `.meta`
// says, or that is not a whole definition file, is removed and fetched again. Writes go to a temporary file and are renamed,
// so an entry is whole or not there.
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ControlOutcome, DefinitionsVehicle, MetadataResult } from '@flight-deck/contract'
import { MavAutopilot, MavType } from '@flight-deck/mavlink'
import type { HeartbeatState } from '@flight-deck/vehicle'

/** ArduPilot's server of parameter definitions. */
export const DEFAULT_SERVER = 'https://autotest.ardupilot.org/Parameters/'

/** How long the latest definitions are used before they are asked for again (7 days, in ms). */
export const LATEST_KEEP_MS = 7 * 86_400_000

/** The most a definition file may be (bytes): ArduPilot's are 1.5 to 3 MB. */
export const MAX_BYTES = 16_777_216

/** How long a download may take (ms), and the server to answer at all. */
const TOTAL_MS = 300_000

/** How long the server may take to list its versions (ms): a dialog waits for them. */
const LIST_MS = 5000

/** The oldest firmware whose definitions are offered: Flight Deck is for ArduPilot 4.4 and newer (R1a). */
const OLDEST = [4, 4]

/** Why a file the server does not have is not there. */
const NO_SUCH = 'the server has no such file'

/** The entries of the cache that are definitions of parameters (the logs' are kept beside them). */
const ENTRY = /^(?:copter|plane|rover|sub|tracker|blimp)-(?:latest\.json|[\d.]+\.xml)$/u

/** A kind of vehicle ArduPilot's server has definitions for. */
export type MetadataVehicle = DefinitionsVehicle

/** The format of a definition file. */
export type MetadataFormat = 'xml' | 'json'

/** The folder of the latest definitions of a kind on the server. */
const LATEST_FOLDER: Record<MetadataVehicle, string> = {
  copter: 'ArduCopter', plane: 'ArduPlane', rover: 'APMrover2', sub: 'ArduSub', tracker: 'AntennaTracker', blimp: 'Blimp',
}

/** The folder of the released versions of a kind on the server ("" when the server keeps none: Blimp). */
const VERSIONED_FOLDER: Record<MetadataVehicle, string> = {
  copter: 'Copter', plane: 'Plane', rover: 'Rover', sub: 'Sub', tracker: 'Tracker', blimp: '',
}

/** The MAV_TYPEs of each kind of vehicle (Drone Configurator's mapping: every VTOL is a Plane, a boat a Rover). */
const TYPES_OF_KIND: Record<MetadataVehicle, number[]> = {
  copter: [
    MavType.QUADROTOR,
    MavType.HEXAROTOR,
    MavType.OCTOROTOR,
    MavType.TRICOPTER,
    MavType.COAXIAL,
    MavType.HELICOPTER,
    MavType.DECAROTOR,
    MavType.DODECAROTOR,
  ],
  plane: [
    MavType.FIXED_WING,
    MavType.VTOL_TAILSITTER_DUOROTOR,
    MavType.VTOL_TAILSITTER_QUADROTOR,
    MavType.VTOL_TILTROTOR,
    MavType.VTOL_FIXEDROTOR,
    MavType.VTOL_TAILSITTER,
    MavType.VTOL_TILTWING,
    MavType.VTOL_RESERVED5,
  ],
  rover: [MavType.GROUND_ROVER, MavType.SURFACE_BOAT],
  sub: [MavType.SUBMARINE],
  tracker: [MavType.ANTENNA_TRACKER],
  blimp: [MavType.AIRSHIP],
}

/** The kind of vehicle of each MAV_TYPE the server has definitions for. */
const KIND_OF_TYPE = new Map<number, MetadataVehicle>(Object.entries(TYPES_OF_KIND)
  .flatMap(([kind, types]) => types.map(t => [t, kind as MetadataVehicle] as const)))

/**
 * The kind of vehicle a heartbeat's type names, or null for one the server has no definitions for.
 *
 * @param type MAV_TYPE
 * @returns the kind, or null
 */
export function kindOfType(type: number): MetadataVehicle | null {
  return KIND_OF_TYPE.get(type) ?? null
}

/**
 * The kind of vehicle of a heartbeat, or null when it is not an ArduPilot the server has definitions for.
 *
 * @param heartbeat the vehicle's heartbeat, or null when none was heard
 * @returns the kind, or null
 */
export function kindOfHeartbeat(heartbeat: HeartbeatState | null): MetadataVehicle | null {
  const ardupilot = heartbeat?.autopilot === MavAutopilot.ARDUPILOTMEGA

  return ardupilot ? kindOfType(heartbeat.type) : null
}

/**
 * The firmware version as "4.6.2" (the top three bytes of AUTOPILOT_VERSION's flight_sw_version), when it is a released
 * one (FIRMWARE_VERSION_TYPE_OFFICIAL in the last byte): a beta or a build of its own has no file of its own on the server.
 *
 * @param sw flight_sw_version, or null when the vehicle didn't say
 * @returns the version, or null
 */
export function releasedVersion(sw: number | null): string | null {
  if (sw === null || sw % 256 !== 255) {
    return null
  }

  return [24, 16, 8].map(shift => Math.floor(sw / 2 ** shift) % 256).join('.')
}

/**
 * Whether a text is a version as the server names them: three numbers of at most three digits, with dots between.
 *
 * @param text the text
 * @returns true when it is
 */
export function isVersion(text: string): boolean {
  return /^\d{1,3}\.\d{1,3}\.\d{1,3}$/u.test(text)
}

/**
 * The address of the definitions of `kind` at `version` (null: the latest), or "" when the server keeps none for it.
 *
 * @param base the server, ending in `/`
 * @param kind the kind of vehicle
 * @param version the version, or null for the latest
 * @returns the address, or ""
 */
export function urlOf(base: string, kind: MetadataVehicle, version: string | null): string {
  if (version === null) {
    return `${base}${LATEST_FOLDER[kind]}/apm.pdef.json`
  }
  const folder = VERSIONED_FOLDER[kind]

  return folder === '' ? '' : `${base}versioned/${folder}/stable-${version}/apm.pdef.xml`
}

/** Whether a trimmed text is a whole definition file, by format. */
const WHOLE: Record<MetadataFormat, (t: string) => boolean> = {
  json: t => t.startsWith('{') && t.endsWith('}') && t.includes('"json"'),
  xml: t => t.includes('<paramfile>') && t.endsWith('</paramfile>'),
}

/**
 * Whether a text is a whole definition file of its format: the latest's JSON (an object with ArduPilot's `"json"` header),
 * or a version's XML (`<paramfile>` to its end). A page of the server's errors, or a file cut short, is not.
 *
 * @param text the text
 * @param format its format
 * @returns true when it is whole
 */
export function isWhole(text: string, format: MetadataFormat): boolean {
  return WHOLE[format](text.trim())
}

/** One entry of the cache, as it was read. */
interface Entry {
  /** The definitions. */
  text: string
  /** When they came (ms since 1970). */
  fetchedAt: number
}

/** What a download came to: the text, or why there is none. */
type Download = { text: string } | { text: null, reason: string }

/**
 * A whole number written in digits, or null for anything else (a `.meta` that was damaged).
 *
 * @param text the text
 * @returns the number, or null
 */
function countOf(text: string | undefined): number | null {
  return text !== undefined && /^\d{1,18}$/u.test(text) ? Number(text) : null
}

/**
 * Removes an entry and its `.meta` (what is not there is not missed).
 *
 * @param path the entry
 */
async function drop(path: string): Promise<void> {
  await Promise.all([rm(path, { force: true }), rm(`${path}.meta`, { force: true })])
}

/**
 * What a `.meta` says: when the entry came, and its size; null when it is damaged.
 *
 * @param text the `.meta`
 * @returns what it says, or null
 */
function metaOf(text: string): { fetchedAt: number, size: number } | null {
  const values = text.trim().split('\n').map(countOf)
  if (values.length !== 2 || values.includes(null)) {
    return null
  }
  const [fetchedAt, size] = values as [number, number]

  return { fetchedAt, size }
}

/**
 * The entry at `path` as its `.meta` says it is, or null when it is not.
 *
 * @param path the entry
 * @param format its format
 * @returns the entry, or null
 */
async function readWhole(path: string, format: MetadataFormat): Promise<Entry | null> {
  const meta = metaOf(await readFile(`${path}.meta`, 'utf8'))
  const text = await readFile(path, 'utf8')
  const fits = meta !== null && meta.size === (await stat(path)).size

  return fits && isWhole(text, format) ? { text, fetchedAt: meta.fetchedAt } : null
}

/**
 * The entry at `path`, or null when there is none or it is not whole (it is then removed, so that it is fetched again).
 *
 * @param path the entry
 * @param format its format
 * @returns the entry, or null
 */
export async function readEntry(path: string, format: MetadataFormat): Promise<Entry | null> {
  try {
    const entry = await readWhole(path, format)
    if (entry !== null) {
      return entry
    }
  } catch {
    // Not there, or unreadable: as good as corrupt.
  }
  await drop(path)

  return null
}

/**
 * Keeps a file the server gave: written beside the entry and renamed, then its `.meta`.
 *
 * @param path the entry
 * @param text the definitions
 * @param fetchedAt when they came
 */
export async function writeEntry(path: string, text: string, fetchedAt: number): Promise<void> {
  try {
    const temporary = `${path}.${process.pid}.tmp`
    await writeFile(temporary, text, 'utf8')
    const { size } = await stat(temporary)
    await rename(temporary, path)
    await writeFile(`${path}.meta`, `${fetchedAt}\n${size}\n`, 'utf8')
  } catch {
    // A cache that cannot be written is no reason not to give the file: it is fetched again next time.
    await drop(path)
  }
}

/**
 * The bytes of a body, refused past `MAX_BYTES`.
 *
 * @param body the body
 * @returns its text, or why not
 */
async function capped(body: ReadableStream<Uint8Array>): Promise<Download> {
  const parts: Uint8Array[] = []
  let got = 0
  for await (const part of body) {
    got += part.length

    if (got > MAX_BYTES) {
      return { text: null, reason: `the file is more than ${MAX_BYTES} bytes` }
    }
    parts.push(part)
  }

  return { text: Buffer.concat(parts).toString('utf8') }
}

/**
 * The body of an answer, refused past `MAX_BYTES` (as the server says it is, then as it comes).
 *
 * @param res the answer
 * @returns its text, or why not
 */
function bodyOf(res: Response): Promise<Download> {
  const declared = Number(res.headers.get('content-length') ?? '0')
  if (declared > MAX_BYTES) {
    return Promise.resolve({ text: null, reason: `the file is ${declared} bytes, more than ${MAX_BYTES}` })
  }

  return res.body === null ? Promise.resolve({ text: '' }) : capped(res.body)
}

/**
 * Why the server's answer is no file, or null when it is one.
 *
 * @param res the answer
 * @returns the reason, or null
 */
function refusal(res: Response): string | null {
  if (res.ok) {
    return null
  }

  return res.status === 404 ? NO_SUCH : `the server answered ${res.status}`
}

/**
 * The text of an error.
 *
 * @param error what was thrown
 * @returns its message
 */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * A download, when it is a whole definition file.
 *
 * @param got the download
 * @param format its format
 * @returns the same, or why it is not one
 */
function wholeOf(got: Download, format: MetadataFormat): Download {
  if (got.text === null || isWhole(got.text, format)) {
    return got
  }

  return { text: null, reason: 'the server sent something that is not a definition file' }
}

/**
 * The answer for the latest definitions kept in the cache (fresh, or stale when the server cannot be reached).
 *
 * @param kept the entry
 * @returns the answer
 */
function latestKept(kept: Entry): MetadataResult {
  return { kind: 'ready', source: 'cache', version: null, text: kept.text, format: 'json' }
}

/**
 * Which of two versions is newer.
 *
 * @param a one
 * @param b the other
 * @returns below 0 when `a` is, above 0 when `b` is
 */
function newerFirst(a: string, b: string): number {
  return b.localeCompare(a, 'en', { numeric: true })
}

/**
 * The versions in the server's list of a kind's folder.
 *
 * @param page the list, a page of links
 * @returns those Flight Deck is for, the newest first
 */
export function versionsIn(page: string): string[] {
  const all = [...page.matchAll(/href="stable-(?<version>\d{1,3}\.\d{1,3}\.\d{1,3})\/"/gu)].map(({ groups }) => groups!.version!)

  return all.filter(version => newerFirst(version, OLDEST.join('.')) <= 0).sort(newerFirst)
}

/** How the definitions are fetched and kept. */
export interface MetadataOptions {
  /** The folder of the user's cache (the definitions go in its `metadata` folder); null keeps nothing. */
  cacheDir: string | null
  /** The `User-Agent` the server sees. */
  userAgent: string
  /** How to ask the server (default: Node's fetch). */
  fetch?: typeof fetch
  /** The server, ending in `/` or not (default: ArduPilot's, or none given). */
  server?: string | undefined
  /** The clock (ms since 1970). */
  clock?: () => number
  /** How long a download may take (ms). */
  timeoutMs?: number
}

/** ArduPilot's parameter definitions: fetched from its server and kept in the user's cache folder. */
export class MetadataSource {
  private readonly options: Required<Omit<MetadataOptions, 'server'>>
  private readonly server: string

  /**
   * A source of definitions.
   *
   * @param options how they are fetched and kept
   */
  constructor(options: MetadataOptions) {
    const { server = DEFAULT_SERVER, ...rest } = options
    this.options = { fetch: globalThis.fetch, clock: Date.now, timeoutMs: TOTAL_MS, ...rest }
    this.server = server.endsWith('/') ? server : `${server}/`
  }

  /**
   * The definitions of a kind of vehicle: those of its exact version when the server has them, else the latest.
   *
   * @param kind the kind of vehicle
   * @param version its released firmware version ("4.6.2"), or null when it has none
   * @returns the definitions, or why there are none
   */
  async definitions(kind: MetadataVehicle, version: string | null): Promise<MetadataResult> {
    const why: string[] = []
    const exact = version !== null && isVersion(version) ? await this.exactFile(kind, version, why) : null

    return exact ?? this.latestFile(kind, why)
  }

  /**
   * Whether no definitions at all are kept, though they could be.
   *
   * @returns true when there are none
   */
  async missing(): Promise<boolean> {
    if (this.options.cacheDir === null) {
      return false
    }
    const names = await readdir(join(this.options.cacheDir, 'metadata')).catch((): string[] => [])

    return !names.some(name => ENTRY.test(name))
  }

  /**
   * Downloads the definitions of a version to keep them. A released version's that are kept already are not asked for again;
   * the latest are, and those kept stay when that fails.
   *
   * @param kind the kind of vehicle
   * @param version the version, or null for the latest
   * @returns whether they are kept now, or why not
   */
  async keep(kind: MetadataVehicle, version: string | null): Promise<ControlOutcome> {
    if (version === null) {
      const path = await this.entryPath(`${kind}-latest.json`)

      return this.kept(await this.fetchAndKeep(urlOf(this.server, kind, null), path, 'json'), path, 'json')
    }

    return isVersion(version) && urlOf(this.server, kind, version) !== ''
      ? this.keepExact(kind, version)
      : { ok: false, reasonKey: 'definitions.reason.noSuch' }
  }

  /**
   * Downloads the definitions of a released version, unless they are kept already.
   *
   * @param kind the kind of vehicle
   * @param version the version, checked
   * @returns whether they are kept now, or why not
   */
  private async keepExact(kind: MetadataVehicle, version: string): Promise<ControlOutcome> {
    const path = await this.entryPath(`${kind}-${version}.xml`)

    return await this.read(path, 'xml') === null
      ? this.kept(await this.fetchAndKeep(urlOf(this.server, kind, version), path, 'xml'), path, 'xml')
      : { ok: true }
  }

  /**
   * How a download that was to be kept ended.
   *
   * @param got the download
   * @param path the entry, or null
   * @param format its format
   * @returns whether it is kept, or why not
   */
  private async kept(got: Download, path: string | null, format: MetadataFormat): Promise<ControlOutcome> {
    if (got.text === null) {
      return { ok: false, reasonKey: `definitions.reason.${got.reason === NO_SUCH ? 'noSuch' : 'unreachable'}` }
    }

    return await this.read(path, format) === null ? { ok: false, reasonKey: 'definitions.reason.notKept' } : { ok: true }
  }

  /**
   * The released versions the server has definitions of.
   *
   * @returns them by the kind of vehicle, the newest first; without the kinds it does not list
   */
  async versions(): Promise<Partial<Record<MetadataVehicle, string[]>>> {
    const folders = Object.entries(VERSIONED_FOLDER).filter(([, folder]) => folder !== '')
    const lists = await Promise.all(folders.map(async ([kind, folder]) => [kind, await this.versionsOf(folder)] as const))

    return Object.fromEntries(lists.filter(([, versions]) => versions.length > 0))
  }

  /**
   * The versions in one of the server's folders.
   *
   * @param folder the folder
   * @returns them; none when the server does not list them in time
   */
  private async versionsOf(folder: string): Promise<string[]> {
    try {
      const res = await this.options.fetch(`${this.server}versioned/${folder}/`, {
        headers: { 'user-agent': this.options.userAgent }, signal: AbortSignal.timeout(LIST_MS),
      })

      return res.ok ? versionsIn(await res.text()) : []
    } catch {
      return []
    }
  }

  /**
   * The definitions of the exact version: from the cache, else the server (and kept). Null when there are none: the server
   * keeps none for the kind or the version, or cannot be reached.
   *
   * @param kind the kind of vehicle
   * @param version the version
   * @param why where the reasons go
   * @returns the definitions, or null
   */
  private async exactFile(kind: MetadataVehicle, version: string, why: string[]): Promise<MetadataResult | null> {
    const url = urlOf(this.server, kind, version)
    if (url === '') {
      return null
    }
    const path = await this.entryPath(`${kind}-${version}.xml`)
    const kept = await this.read(path, 'xml')
    if (kept !== null) {
      return { kind: 'ready', source: 'cache', version, text: kept.text, format: 'xml' }
    }
    const got = await this.fetchAndKeep(url, path, 'xml')
    if (got.text === null) {
      why.push(got.reason)

      return null
    }

    return { kind: 'ready', source: 'versioned', version, text: got.text, format: 'xml' }
  }

  /**
   * The latest definitions: from the cache while they are fresh, else the server (and kept), else what the cache has, stale.
   *
   * @param kind the kind of vehicle
   * @param why where the reasons go
   * @returns the definitions, or why there are none
   */
  private async latestFile(kind: MetadataVehicle, why: string[]): Promise<MetadataResult> {
    const path = await this.entryPath(`${kind}-latest.json`)
    const kept = await this.read(path, 'json')
    if (this.fresh(kept)) {
      return latestKept(kept)
    }
    const got = await this.fetchAndKeep(urlOf(this.server, kind, null), path, 'json')
    if (got.text !== null) {
      return { kind: 'ready', source: 'latest', version: null, text: got.text, format: 'json' }
    }
    why.push(got.reason)

    return kept === null ? { kind: 'none', reasonKey: 'metadata.unavailable' } : latestKept(kept)
  }

  /**
   * Whether the latest definitions kept are fresh enough to use without asking the server.
   *
   * @param kept the entry, or null
   * @returns true when they are
   */
  private fresh(kept: Entry | null): kept is Entry {
    return kept !== null && this.options.clock() - kept.fetchedAt < LATEST_KEEP_MS
  }

  /**
   * An entry of the cache, when there's a cache.
   *
   * @param path the entry, or null
   * @param format its format
   * @returns the entry, or null
   */
  private read(path: string | null, format: MetadataFormat): Promise<Entry | null> {
    return path === null ? Promise.resolve(null) : readEntry(path, format)
  }

  /**
   * Downloads a file, and keeps it when there's a cache.
   *
   * @param url its address
   * @param path the entry, or null
   * @param format its format
   * @returns its text, or why not
   */
  private async fetchAndKeep(url: string, path: string | null, format: MetadataFormat): Promise<Download> {
    const got = await this.download(url, format)
    if (got.text !== null && path !== null) {
      await writeEntry(path, got.text, this.options.clock())
    }

    return got
  }

  /**
   * Where an entry of the cache is, its folder made when it is not there. `name` is made by this class, never from outside.
   *
   * @param name the entry's name
   * @returns its path, or null when nothing is kept
   */
  private async entryPath(name: string): Promise<string | null> {
    if (this.options.cacheDir === null) {
      return null
    }
    const folder = join(this.options.cacheDir, 'metadata')
    try {
      await mkdir(folder, { recursive: true })
    } catch {
      return null
    }

    return join(folder, name)
  }

  /**
   * Asks the server for one file, and gives its text when it is a whole definition file.
   *
   * @param url its address
   * @param format its format
   * @returns its text, or why not
   */
  private async download(url: string, format: MetadataFormat): Promise<Download> {
    try {
      const res = await this.options.fetch(url, {
        headers: { 'user-agent': this.options.userAgent },
        signal: AbortSignal.timeout(this.options.timeoutMs),
      })
      const refused = refusal(res)

      return refused === null ? wholeOf(await bodyOf(res), format) : { text: null, reason: refused }
    } catch (error) {
      return { text: null, reason: `the server cannot be reached (${errorText(error)})` }
    }
  }
}
