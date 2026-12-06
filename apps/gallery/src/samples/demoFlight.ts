// The gallery's stand-ins for what the app gives the map and the HUD: a vehicle flying a circle round home (a MapSource),
// tiles drawn in the page (a MapTiles that needs no network, so the gallery looks the same every time), and fixed HUD reports.
import { COLOR, FONT } from '@flight-deck/design'
import type { HudInput } from '@flight-deck/ui-instruments'
import { type LatLon, type MapSource, type MapTiles, TILE, TileError, Trail, type VehicleMark } from '@flight-deck/ui-map'
import { type Ref, ref, shallowRef } from 'vue'

/** Home of the demo flight (ArduPilot's SITL default, Zurich). */
export const HOME: LatLon = { lat: 47.397742, lon: 8.545594 }

/** The circle's radius (m). */
const RADIUS_M = 150

/** How long a lap takes (ms). */
const LAP_MS = 60_000

/** How high the vehicle flies above home (m). */
const HEIGHT_M = 40

/** Metres in a degree of latitude. */
const METRES_PER_DEGREE = 111_195

/** How often the vehicle moves (ms). */
const STEP_MS = 200

/**
 * Where the vehicle is at a moment of its flight: on the circle, flying clockwise seen from above (from north to east),
 * heading along the circle.
 *
 * @param ms how long it has flown
 * @returns its marker
 */
export function circleAt(ms: number): VehicleMark {
  const angle = (2 * Math.PI * ms) / LAP_MS
  const north = RADIUS_M * Math.cos(angle)
  const east = RADIUS_M * Math.sin(angle)
  const lat = HOME.lat + north / METRES_PER_DEGREE
  const lon = HOME.lon + east / (METRES_PER_DEGREE * Math.cos((HOME.lat * Math.PI) / 180))
  const heading = (((angle * 180) / Math.PI + 90) % 360 + 360) % 360

  return { lat, lon, heading, height: HEIGHT_M, ageMs: 0, stale: false }
}

/** A map source that flies, and stops. */
export interface DemoFlight extends MapSource {
  /** Stops the flight (the component that started it goes). */
  stop: () => void
}

/**
 * A vehicle flying a circle round home, moved every STEP_MS, with its trail.
 *
 * @param now the clock (ms)
 * @returns the source
 */
export function demoFlight(now: () => number = Date.now): DemoFlight {
  const start = now()
  const trail = new Trail()
  const vehicle = shallowRef<VehicleMark | null>(null)
  const path = shallowRef<readonly LatLon[]>([])
  const move = (): void => {
    vehicle.value = circleAt(now() - start)
    trail.add(vehicle.value)
    path.value = trail.all
  }
  move()
  const timer = setInterval(move, STEP_MS)

  return { kind: 'live', vehicle, trail: path, home: ref(HOME), stop: () => clearInterval(timer) }
}

/**
 * Draws a tile: the map's ground, a grid line on two edges, and its zoom, column and row.
 *
 * @param context where to draw
 * @param name the tile's name
 */
function paintTile(context: OffscreenCanvasRenderingContext2D, name: string): void {
  context.fillStyle = COLOR.map
  context.fillRect(0, 0, TILE, TILE)
  context.strokeStyle = COLOR.border
  context.strokeRect(0.5, 0.5, TILE, TILE)
  context.fillStyle = COLOR.textDim
  context.font = `12px ${FONT.mono}`
  context.fillText(name, 8, 20)
}

/**
 * A tile drawn in the page, as PNG bytes.
 *
 * @param z the zoom
 * @param x the column
 * @param y the row
 * @returns the tile
 */
async function drawnTile(z: number, x: number, y: number): Promise<{ bytes: Uint8Array, contentType: string }> {
  if (typeof OffscreenCanvas === 'undefined') {
    throw new TileError('UNAVAILABLE', 'no OffscreenCanvas')
  }
  const canvas = new OffscreenCanvas(TILE, TILE)
  const context = canvas.getContext('2d')
  if (context) {
    paintTile(context, `${z}/${x}/${y}`)
  }
  const blob = await canvas.convertToBlob({ type: 'image/png' })

  return { bytes: new Uint8Array(await blob.arrayBuffer()), contentType: 'image/png' }
}

/** The switches of the drawn tiles: the map's own, and the gallery can turn them. */
export interface DrawnTiles extends MapTiles {
  /** Whether tiles are drawn at all. */
  readonly enabled: Ref<boolean>
}

/**
 * Tiles drawn in the page: a grid with each tile's name (a source of the gallery's own, which needs no credit).
 *
 * @returns the tile service
 */
export function drawnTiles(): DrawnTiles {
  const enabled = ref(true)
  const source = { id: 'drawn', name: 'drawn', attribution: '', attributionUrl: '', allowOffline: true, custom: false }

  return {
    enabled,
    offline: ref(false),
    source: ref('drawn'),
    info: ref({ sources: [source] }),
    status: ref(null),
    tile: (z, x, y) => (enabled.value ? drawnTile(z, x, y) : Promise.reject(new TileError('DISABLED'))),
    cancelTile: () => undefined,
    refresh: () => Promise.resolve(),
  }
}

/** A vehicle in flight, everything live. */
export const FLYING: HudInput = {
  armed: true,
  mode: 'AUTO',
  heartbeatAgeMs: 100,
  attitude: { roll: 12, pitch: 4, ageMs: 100 },
  speed: { groundspeed: 12.4, climb: 0.5, heading: 47, ageMs: 100 },
  position: { relativeAltitude: 85, ageMs: 100 },
}

/** The HUD's states, each from a fixed report. */
export const HUD_STATES = {
  flying: { input: FLYING, reconnecting: false },
  stale: { input: { ...FLYING, speed: { groundspeed: 12.4, climb: 0.5, heading: 47, ageMs: 4000 } }, reconnecting: false },
  silent: { input: { ...FLYING, heartbeatAgeMs: 5000 }, reconnecting: false },
  reconnecting: { input: FLYING, reconnecting: true },
  nothing: { input: undefined, reconnecting: false },
} as const
