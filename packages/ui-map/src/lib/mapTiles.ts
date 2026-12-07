// Where the map gets its tiles from, and what it knows of them: the app gives one. In Drone Configurator this was the page's
// map settings model over its backend (`map.tile`, `map.cancel`, `map.sources`, the `map.status` event); here it is an
// interface, so the map knows nothing of a backend. Flight Deck's own tile service (packages/tiles: HTTP with limits, a disk
// cache, offline prefetch) is to answer it through the contract; until then `httpTiles` (httpTiles.ts) asks the server itself.
import type { Ref } from 'vue'

/** A tile's bytes and their type. */
export interface TileBytes {
  /** The bytes of the image. */
  bytes: Uint8Array
  /** Their MIME type (`image/png`). */
  contentType: string
}

/** A source of tiles, as the tile service describes it. */
export interface MapSourceInfo {
  /** Its id (`osm`, `custom`). */
  id: string
  /** Its name, for people. */
  name: string
  /** The credit the map must show with its tiles (may be empty for a source of the user's own). */
  attribution: string
  /** Where the credit links to. */
  attributionUrl: string
  /** Whether the source's terms allow keeping tiles for offline use beyond browsing. */
  allowOffline: boolean
  /** Whether the user gave its address. */
  custom: boolean
}

/** What the tile service says of its sources (the part the map needs). */
export interface MapSourcesInfo {
  /** The sources there are. */
  sources: readonly MapSourceInfo[]
  /** What else they depend on (a key). */
  key?: string
}

/** What the tile service is doing. */
export type MapState = 'online' | 'offline' | 'disabled' | 'backing-off'

/** The last state the tile service said it is in. */
export interface MapStatus {
  /** The state. */
  state: MapState
  /** Why, in English, for people (the server's trouble). */
  reason?: string
  /** When it asks the server again (ms), if it knows. */
  retryAfterMs?: number
}

/**
 * The map's tiles: where they come from, the switches that govern them, and what the service says of itself. A tile that cannot
 * be had rejects with an error that has a `code`: `NOT_FOUND`, `BAD_TYPE`, `TOO_BIG`, `BAD_REQUEST`, `DISABLED`,
 * `OFFLINE_MISS`, `RATE_LIMITED`, `UNAVAILABLE`, or `ABORTED` for one that was cancelled (see tileLoader.ts and mapText.ts).
 */
export interface MapTiles {
  /** Whether tiles are loaded at all (the settings' switch). */
  readonly enabled: Readonly<Ref<boolean>>
  /** Whether only the tiles that were kept are used. */
  readonly offline: Readonly<Ref<boolean>>
  /** The id of the source in use. */
  readonly source: Readonly<Ref<string>>
  /** What the service says of the sources, or null before it has said. A change makes the map ask for every tile again. */
  readonly info: Readonly<Ref<MapSourcesInfo | null>>
  /** The last state the service said it is in, or null. */
  readonly status: Readonly<Ref<MapStatus | null>>
  /** Asks for a tile of the source in use. */
  tile: (z: number, x: number, y: number) => Promise<TileBytes>
  /** Stops waiting for a tile that was asked for (it left the screen). Never throws. */
  cancelTile: (z: number, x: number, y: number) => void
  /** Asks the service about its sources again (the map does when it is shown). */
  refresh: () => Promise<void>
}

/** An error with the code the map understands. */
export class TileError extends Error {
  /**
   * Makes the error.
   *
   * @param code the code (see `MapTiles`)
   * @param message what happened, for people
   */
  constructor(readonly code: string, message = code) {
    super(message)
    this.name = 'TileError'
  }
}
