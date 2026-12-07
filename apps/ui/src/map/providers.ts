// Where the maps come from (R39): OpenStreetMap and Esri's pictures for everyone, others with a key of the user's, and any map of
// the user's own.

/** The settings that hold the users' keys, and the address of the map of their own. */
export type ProviderKey = 'mapboxKey' | 'maptilerKey' | 'thunderforestKey' | 'mapUrl'

/** A map. */
export interface Provider {
  /** Its name in the settings. */
  id: string
  /** Its name, for people. */
  name: string
  /** The credit that is shown with it. */
  attribution: string
  /** Where the credit leads. */
  attributionUrl: string
  /** The address of its tiles: `{z}`, `{x}`, `{y}` (`{-y}` counted from the south; `{bbox}` for a WMS), and `{key}`. */
  template: string
  /** The setting it needs. */
  needs?: ProviderKey
  /** Whether its terms leave it to the user to keep whole areas of it. */
  allowOffline?: boolean
}

const OSM = '© OpenStreetMap contributors'

/** The maps. */
export const PROVIDERS: readonly Provider[] = [
  {
    id: 'osm', name: 'OpenStreetMap', attribution: OSM, attributionUrl: 'https://www.openstreetmap.org/copyright',
    template: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  },
  {
    id: 'esri', name: 'Esri World Imagery', attribution: 'Esri, Maxar, Earthstar Geographics, and the GIS User Community',
    attributionUrl: 'https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9',
    template: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  },
  {
    id: 'esriTopo', name: 'Esri World Topographic', attribution: `Esri, HERE, Garmin, FAO, NOAA, USGS, ${OSM}`,
    attributionUrl: 'https://www.arcgis.com/home/item.html?id=30e5fe3149c34df1ba922e6f5bbf808f',
    template: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
  },
  {
    id: 'esriStreets', name: 'Esri World Streets', attribution: `Esri, HERE, Garmin, USGS, ${OSM}`,
    attributionUrl: 'https://www.arcgis.com/home/item.html?id=3b93337983e9436f8db950e38a8629af',
    template: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
  },
  {
    id: 'opentopo', name: 'OpenTopoMap', attribution: `${OSM}, SRTM | © OpenTopoMap (CC-BY-SA)`,
    attributionUrl: 'https://opentopomap.org/about', template: 'https://tile.opentopomap.org/{z}/{x}/{y}.png',
  },
  {
    id: 'mapbox', name: 'Mapbox Satellite Streets', attribution: `© Mapbox ${OSM} © Maxar`,
    attributionUrl: 'https://www.mapbox.com/about/maps/', needs: 'mapboxKey',
    template: 'https://api.mapbox.com/styles/v1/mapbox/satellite-streets-v12/tiles/256/{z}/{x}/{y}?access_token={key}',
  },
  {
    id: 'maptiler', name: 'MapTiler Hybrid', attribution: `© MapTiler ${OSM}`,
    attributionUrl: 'https://www.maptiler.com/copyright/', needs: 'maptilerKey',
    template: 'https://api.maptiler.com/maps/hybrid/256/{z}/{x}/{y}.jpg?key={key}',
  },
  {
    id: 'thunderforest', name: 'Thunderforest Outdoors', attribution: `Maps © Thunderforest, data ${OSM}`,
    attributionUrl: 'https://www.thunderforest.com', needs: 'thunderforestKey',
    template: 'https://tile.thunderforest.com/outdoors/{z}/{x}/{y}.png?apikey={key}',
  },
  { id: 'custom', name: 'Custom', attribution: '', attributionUrl: '', template: '', needs: 'mapUrl', allowOffline: true },
]

/** Their names in the settings. */
export const PROVIDER_IDS = PROVIDERS.map(({ id }) => id)

/** Half the width of the world, as a map has it (m). */
const HALF_WORLD = 20_037_508.342789244

/**
 * The edges of a tile, as a WMS wants them (EPSG:3857).
 *
 * @param z the zoom
 * @param x the column
 * @param y the row
 * @returns west, south, east, north
 */
function edges(z: number, x: number, y: number): string {
  const size = 2 * HALF_WORLD / 2 ** z

  return [x * size - HALF_WORLD, HALF_WORLD - (y + 1) * size, (x + 1) * size - HALF_WORLD, HALF_WORLD - y * size].join(',')
}

/**
 * The address of a tile.
 *
 * @param provider the map
 * @param secret the user's key, or the address of the map of their own
 * @param tile which tile: its zoom, column and row
 * @returns the address, or null when the key or the address is missing
 */
export function tileAddress(provider: Provider, secret: string, tile: readonly [number, number, number]): string | null {
  if (provider.needs !== undefined && secret.trim() === '') {
    return null
  }
  const [z, x, y] = tile
  const values: Record<string, string> = {
    'z': String(z), 'x': String(x), 'y': String(y), '-y': String(2 ** z - 1 - y), 'bbox': edges(z, x, y),
    'key': encodeURIComponent(secret.trim()),
  }

  return (provider.template || secret.trim()).replaceAll(/\{(?<name>-?\w+)\}/gu, (all, name: string) => values[name] ?? all)
}
