// @flight-deck/ui-map: Drone Configurator's map engine, Flight Deck's own from here on. The styles are a separate entry
// (`import '@flight-deck/ui-map/styles.css'`, after the design's), the map's words are `mapMessages` (merge them into the app's
// `en` catalog). The app gives the map its tiles (`MapTiles`) and what goes over it (`MapSource`).

// The components.
export { default as FlightMap } from './components/FlightMap.vue'

export { default as MapOverlay } from './components/MapOverlay.vue'

// The map without its markup.
export { type FlightMap as FlightMapState, WORLD, forgetMapView, useFlightMap } from './composables/useFlightMap'

// The geometry: Web Mercator tiles, views, what is on screen.
export {
  MAX_LAT,
  MAX_ZOOM,
  MIN_ZOOM,
  type Point,
  type Size,
  TILE,
  type TilePlace,
  type View,
  clamp,
  fitView,
  panView,
  placeAt,
  project,
  screenOf,
  tileKey,
  tilesIn,
  unproject,
  worldSize,
  wrapLon,
  zoomView,
} from './lib/geo'

// What the app gives the map: what goes over it, and its tiles.
export { type MapSource } from './lib/mapSource'

export { type MapFrame, drawVehicleFrame } from './lib/frame'

export {
  type MapSourceInfo,
  type MapSourcesInfo,
  type MapState,
  type MapStatus,
  type MapTiles,
  type TileBytes,
  TileError,
} from './lib/mapTiles'

export { type HttpSource, type HttpTiles, type HttpTilesOptions, OSM_SOURCE, httpTiles, tileUrl } from './lib/httpTiles'

export {
  MAP_CACHE_KEY,
  MAP_CACHE_SIZES_MB,
  MAP_DEFAULT_CACHE,
  MAP_ENABLED_KEY,
  MAP_OFFLINE_KEY,
  MAP_SOURCES,
  MAP_SOURCE_KEY,
  MAP_URL_KEY,
  MAP_USER_AGENT,
  flagOf,
  pickOf,
} from './lib/mapPrefs'

// The tiles of one map.
export { AT_ONCE, type Failure, KEPT, RETRY_MS, type TileDeps, TileLoader } from './lib/tileLoader'

// The vehicle, its trail and home.
export {
  type LatLon,
  type PositionLike,
  STALE_MS,
  TRAIL_CAP,
  TRAIL_JUMP_M,
  TRAIL_STEP_M,
  Trail,
  type VehicleMark,
  drawable,
  markOf,
  metresBetween,
} from './lib/track'

// The map's words.
export { type ChipState, OSM_CREDIT, type Say, chipOf, creditOf, lastHeardText, vehicleLabel } from './lib/mapText'

export { mapMessages } from './i18n'
