// The maps' tiles, of the map chosen in the settings, as the backend fetches and keeps them.
import { type LatLon, type MapSourcesInfo, type MapTiles, TileError, httpTiles, project, worldSize } from '@flight-deck/ui-map'
import { type ComputedRef, type InjectionKey, computed, inject, ref } from 'vue'
import type { ToolClient } from '../backend/toolStores'
import type { Preferences } from '../preferences'
import { PROVIDERS, type Provider, tileAddress } from './providers'

/** The maps' tiles, and what they are kept with. */
export interface AppTiles extends MapTiles {
  /** The map in use. */
  readonly provider: ComputedRef<Provider>
  /** Asks for a tile, to keep it: whether it came. */
  keep(z: number, x: number, y: number): Promise<boolean>
}

/** The most tiles that are kept at once. */
export const MOST_TILES = 4000

/**
 * The tiles of an area.
 *
 * @param places the area: all between them
 * @param from the least zoom
 * @param to the most
 * @returns the tiles: zoom, column, row (no more than one over the most)
 */
export function tilesOf(places: readonly LatLon[], from: number, to: number): [number, number, number][] {
  const tiles: [number, number, number][] = []
  for (let z = from; z <= to && tiles.length <= MOST_TILES; z += 1) {
    const spots = places.map(({ lat, lon }) => project(lat, lon, z))
    const tile = worldSize(z) / 2 ** z
    const [xs, ys] = [spots.map(({ x }) => Math.floor(x / tile)), spots.map(({ y }) => Math.floor(y / tile))]
    const [west, north] = [Math.min(...xs), Math.min(...ys)]
    const [wide, high] = [Math.max(...xs) - west + 1, Math.max(...ys) - north + 1]
    const room = Math.min(wide * high, MOST_TILES + 1 - tiles.length)
    tiles.push(...Array.from(
      { length: room }, (_, i): [number, number, number] => [z, west + i % wide, north + Math.floor(i / wide)],
    ))
  }

  return tiles
}

/**
 * The tiles over a backend client.
 *
 * @param client the client
 * @param settings the settings
 * @returns the tiles
 */
export function createTiles(client: Pick<ToolClient, 'request'>, settings: Preferences): AppTiles {
  const provider = computed(() => PROVIDERS.find(({ id }) => id === settings.mapSource.value) ?? PROVIDERS[0]!)
  const secret = computed(() => (provider.value.needs === undefined ? '' : settings[provider.value.needs].value))
  const info = computed<MapSourcesInfo>(() => {
    const { id, name, attribution, attributionUrl, allowOffline = false } = provider.value

    // (Of the key too: when it changes, the map asks again.)
    return { key: secret.value, sources: [{ id, name, attribution, attributionUrl, allowOffline, custom: id === 'custom' }] }
  })
  const tile: MapTiles['tile'] = async (z, x, y) => {
    const url = tileAddress(provider.value, secret.value, [z, x, y])
    if (url === null) {
      throw new TileError('BAD_REQUEST')
    }
    const result = await client.request('map.tile', { url, offline: settings.mapOffline.value })
    if (!result.ok) {
      throw new TileError(result.code)
    }

    return { bytes: result.data, contentType: result.type }
  }

  return {
    enabled: ref(true), offline: settings.mapOffline, source: computed(() => provider.value.id), info, status: ref(null),
    provider, tile, cancelTile: () => undefined, refresh: () => Promise.resolve(),
    keep: async (z, x, y) => {
      const [result] = await Promise.allSettled([tile(z, x, y)])

      return result.status === 'fulfilled'
    },
  }
}

/** Where the tiles are provided. */
export const TILES: InjectionKey<AppTiles> = Symbol('tiles')

/**
 * The tiles the app provided.
 *
 * @returns the tiles
 */
export function useTiles(): MapTiles {
  return inject(TILES) ?? httpTiles()
}
