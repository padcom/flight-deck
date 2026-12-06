// A tile service that asks the tile server from the page: Drone Configurator's default source (OpenStreetMap's standard
// layer), over `fetch`, with the tiles on their way cancelled when they leave the screen. A stand-in until packages/tiles
// serves them through the contract: it keeps no tiles (the browser's HTTP cache only), so offline mode has none, and it has no
// limits of its own on the server (OpenStreetMap's tile usage policy wants them: the backend's job). See the README.
import { type Ref, ref } from 'vue'
import type { MapSourceInfo, MapSourcesInfo, MapStatus, MapTiles, TileBytes } from './mapTiles'
import { TileError } from './mapTiles'

/** A source the page can ask: what the service says of it, and the address of its tiles. */
export interface HttpSource extends MapSourceInfo {
  /** The URL of a tile, with `{z}`, `{x}` and `{y}`. */
  template: string
}

/** The built-in source: OpenStreetMap's standard tile layer (Drone Configurator's default). */
export const OSM_SOURCE: HttpSource = {
  id: 'osm',
  name: 'OpenStreetMap',
  attribution: '© OpenStreetMap contributors',
  attributionUrl: 'https://www.openstreetmap.org/copyright',
  template: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  allowOffline: false,
  custom: false,
}

/** What the service needs. */
export interface HttpTilesOptions {
  /** The sources (OpenStreetMap's alone when none are given). */
  sources?: readonly HttpSource[]
  /** The id of the source in use at first (the first source's when none). */
  source?: string
  /** How a tile is fetched (the window's `fetch` when none: given in the tests). */
  fetch?: typeof fetch
}

/** The service, with its switches writable: the app's settings set them. */
export interface HttpTiles extends MapTiles {
  /** Whether tiles are loaded at all. */
  readonly enabled: Ref<boolean>
  /** Whether only the tiles that were kept are used (there are none: every tile is `OFFLINE_MISS`). */
  readonly offline: Ref<boolean>
  /** The id of the source in use. */
  readonly source: Ref<string>
}

/** The codes of the HTTP statuses that have one of their own. */
const STATUS_CODES: Readonly<Record<number, string>> = { 400: 'BAD_REQUEST', 404: 'NOT_FOUND', 429: 'RATE_LIMITED' }

/**
 * The address of a tile.
 *
 * @param template the source's URL, with `{z}`, `{x}` and `{y}`
 * @param z the zoom
 * @param x the column
 * @param y the row
 * @returns the URL
 */
export function tileUrl(template: string, z: number, x: number, y: number): string {
  return template.replaceAll('{z}', String(z)).replaceAll('{x}', String(x)).replaceAll('{y}', String(y))
}

/**
 * The code of an HTTP status that is not a tile.
 *
 * @param status the status
 * @returns the code
 */
function codeOfStatus(status: number): string {
  return STATUS_CODES[status] ?? 'UNAVAILABLE'
}

/**
 * Throws the code of an answer that is not a tile: an HTTP error, or something that is not an image.
 *
 * @param response the server's answer
 * @returns the type of the image
 */
function imageType(response: Response): string {
  if (!response.ok) {
    throw new TileError(codeOfStatus(response.status), `HTTP ${response.status}`)
  }
  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.startsWith('image/')) {
    throw new TileError('BAD_TYPE')
  }

  return contentType
}

/**
 * The bytes of an answer, when it is an image.
 *
 * @param response the server's answer
 * @returns the tile
 */
async function bytesOf(response: Response): Promise<TileBytes> {
  const contentType = imageType(response)

  return { bytes: new Uint8Array(await response.arrayBuffer()), contentType }
}

/**
 * What the service says of a source (its address left out: it may hold a key).
 *
 * @param source the source
 * @returns what the map is told
 */
function infoOf(source: HttpSource): MapSourceInfo {
  const { id, name, attribution, attributionUrl, allowOffline, custom } = source

  return { id, name, attribution, attributionUrl, allowOffline, custom }
}

/**
 * Asks the window's `fetch` (bound to it: a `fetch` called on another object throws).
 *
 * @param input what to fetch
 * @param init how
 * @returns the answer
 */
function windowFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return globalThis.fetch(input, init)
}

/**
 * An error of `fetch` as a tile error: a cancelled tile, or a server that cannot be reached.
 *
 * @param error what was thrown
 * @returns the error to throw
 */
function failureOf(error: unknown): unknown {
  if (error instanceof TileError) {
    return error
  }

  return new TileError((error as { name?: unknown }).name === 'AbortError' ? 'ABORTED' : 'UNAVAILABLE', String(error))
}

/** The service. */
class HttpTileService implements HttpTiles {
  readonly enabled = ref(true)
  readonly offline = ref(false)
  readonly source: Ref<string>
  readonly info: Ref<MapSourcesInfo | null> = ref(null)
  readonly status: Ref<MapStatus | null> = ref(null)
  private readonly sources: readonly HttpSource[]
  private readonly fetcher: typeof fetch
  private readonly flying = new Map<string, AbortController>()

  /**
   * Makes the service.
   *
   * @param options the sources and the fetch
   */
  constructor(options: HttpTilesOptions) {
    this.sources = options.sources ?? [OSM_SOURCE]
    this.source = ref(options.source ?? this.firstId())
    this.fetcher = options.fetch ?? windowFetch
  }

  async tile(z: number, x: number, y: number): Promise<TileBytes> {
    const { template } = this.usable()
    const key = `${z}/${x}/${y}`
    const controller = new AbortController()
    this.flying.set(key, controller)

    try {
      return await bytesOf(await this.fetcher(tileUrl(template, z, x, y), { signal: controller.signal }))
    } catch (error) {
      throw failureOf(error)
    } finally {
      this.flying.delete(key)
    }
  }

  cancelTile(z: number, x: number, y: number): void {
    this.flying.get(`${z}/${x}/${y}`)?.abort()
  }

  refresh(): Promise<void> {
    this.info.value = { sources: this.sources.map(infoOf) }

    return Promise.resolve()
  }

  /**
   * The id of the first source.
   *
   * @returns it, or nothing when there is no source
   */
  private firstId(): string {
    return this.sources[0]?.id ?? ''
  }

  /**
   * Throws when the switches say no tile is to be asked for: tiles off, or offline (no tile is kept here).
   */
  private allowed(): void {
    if (!this.enabled.value) {
      throw new TileError('DISABLED')
    }
    if (this.offline.value) {
      throw new TileError('OFFLINE_MISS')
    }
  }

  /**
   * The source in use, when tiles may be asked for.
   *
   * @returns the source
   */
  private usable(): HttpSource {
    this.allowed()
    const found = this.sources.find(one => one.id === this.source.value)
    if (!found) {
      throw new TileError('BAD_REQUEST')
    }

    return found
  }
}

/**
 * A tile service that asks the tile server from the page (a stand-in for packages/tiles).
 *
 * @param options the sources and the fetch
 * @returns the service
 */
export function httpTiles(options: HttpTilesOptions = {}): HttpTiles {
  return new HttpTileService(options)
}
