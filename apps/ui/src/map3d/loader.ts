// Brings the ground of the 3D map: its tiles' heights and pictures, around the place that is looked at.
import { type LatLon, type MapTiles, metresBetween } from '@flight-deck/ui-map'
import { type Tile, cornersOf, tilesAround } from './ground'
import type { Painter } from './painter'

/** What it needs. */
export interface LoaderParts {
  /** The map's tiles. */
  tiles: Pick<MapTiles, 'tile'>
  /** How high the ground is at places (m above the sea; null: not known). */
  heights(places: readonly LatLon[]): Promise<(number | null)[]>
  /** What draws it. */
  painter: Pick<Painter, 'ground' | 'picture' | 'keep'>
  /** Makes a picture of a tile. */
  decode(bytes: Blob): Promise<ImageBitmap>
}

/** Where the middle of what is drawn is. */
export interface Origin extends LatLon {
  /** How high the ground is there (m above the sea). */
  base: number
}

/** How far (m) the place that is looked at may be from the middle. */
const FAR_M = 20_000

/** Brings the ground. */
export class GroundLoader {
  /** The middle of what is drawn; null until it is known how high it is. */
  origin: Origin | null = null
  private wanted = ''
  private asking = false

  /**
   * Brings the ground.
   *
   * @param parts what it needs
   */
  constructor(private readonly parts: LoaderParts) {}

  /**
   * Looks at a place.
   *
   * @param at the place
   * @param zoom the map's zoom
   */
  async look(at: LatLon, zoom: number): Promise<void> {
    const origin = await this.originFor(at)
    if (origin !== null) {
      await this.bringAll(tilesAround(at, zoom), origin)
    }
  }

  /**
   * Brings tiles, unless they were brought.
   *
   * @param tiles the tiles
   * @param origin where the middle is
   */
  private async bringAll(tiles: readonly Tile[], origin: Origin): Promise<void> {
    const middle = `${tiles[0]?.key} ${origin.lat}`
    if (this.wanted === middle) {
      return
    }
    this.wanted = middle
    this.parts.painter.keep(new Set(tiles.map(({ key }) => key)))
    await Promise.allSettled(tiles.map(tile => this.bring(tile, origin, middle)))
  }

  /**
   * Whether a place is near the middle.
   *
   * @param at the place
   * @returns true when it is
   */
  private isNear(at: LatLon): boolean {
    return this.origin !== null && metresBetween(this.origin, at) < FAR_M
  }

  /**
   * The middle of what is drawn.
   *
   * @param at the place that is looked at
   * @returns the middle; null while it isn't known how high that is
   */
  private async originFor(at: LatLon): Promise<Origin | null> {
    if (this.asking || this.isNear(at)) {
      return this.origin
    }
    this.asking = true
    const [base] = await this.parts.heights([at])
    this.asking = false
    this.origin = { lat: at.lat, lon: at.lon, base: base ?? 0 }

    return this.origin
  }

  /**
   * Brings a tile.
   *
   * @param tile the tile
   * @param origin where the middle is
   * @param middle what was looked at
   */
  private async bring(tile: Tile, origin: Origin, middle: string): Promise<void> {
    const { painter, tiles, decode } = this.parts
    const heights = await this.parts.heights(tile.places)
    if (this.wanted !== middle) {
      return
    }
    painter.ground(tile.key, cornersOf(tile, origin, heights, origin.base))
    const { bytes, contentType } = await tiles.tile(tile.z, tile.x, tile.y)
    const picture = await decode(new Blob([bytes as BlobPart], { type: contentType }))

    if (this.wanted === middle) {
      painter.picture(tile.key, picture)
    }
  }
}
