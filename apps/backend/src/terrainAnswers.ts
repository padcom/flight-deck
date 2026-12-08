// Gives the vehicles the heights of the ground they ask for (TERRAIN_REQUEST), to follow the terrain with: blocks of 4 by 4,
// of a grid that begins at the request's south-west corner (8 blocks east in each of 7 rows going north).
import { type MavLinkConnection, type Received, TerrainData, TerrainRequest } from '@flight-deck/mavlink'
import type { VehicleLink } from './link'
import { Tap } from './tap'
import type { Terrain } from './terrain'

/** How often the link is looked at (ms). */
const FOLLOW_MS = 1000

/** How long is waited between two blocks, for a slow radio (ms). */
const PACE_MS = 20

/** How long nothing is looked up after heights could not be had (ms). */
const REST_MS = 30_000

/** The heights along a block's side, the blocks of a row, and the blocks of a request. */
const [SIDE, ROW, BLOCKS] = [4, 8, 56]

/** Metres in 1e-7 of a degree of latitude, as ArduPilot has it. */
const METRES = 0.011131884502145034

/** Where a request's grid begins (1e-7 degrees), and how far apart its heights are (m). */
type Grid = Pick<TerrainRequest, 'lat' | 'lon' | 'gridSpacing'>

/**
 * The blocks a request asks for.
 *
 * @param mask the request's mask
 * @returns their numbers
 */
export function blocksOf(mask: bigint): number[] {
  return Array.from({ length: BLOCKS }, (_, bit) => bit).filter(bit => ((mask >> BigInt(bit)) & 1n) === 1n)
}

/**
 * The places of a block's heights, in the order it has them.
 *
 * @param grid the grid
 * @param bit the block's number
 * @returns the places
 */
export function placesOf(grid: Grid, bit: number): { lat: number, lon: number }[] {
  return Array.from({ length: SIDE * SIDE }, (_, i) => {
    const north = (Math.floor(bit / ROW) * SIDE + Math.floor(i / SIDE)) * grid.gridSpacing / METRES
    const east = (bit % ROW * SIDE + i % SIDE) * grid.gridSpacing / METRES
    const scale = Math.max(0.01, Math.cos((grid.lat + north / 2) * 1e-7 * Math.PI / 180))

    return { lat: (grid.lat + north) * 1e-7, lon: (grid.lon + east / scale) * 1e-7 }
  })
}

/** Gives the vehicles their heights. */
export class TerrainAnswers {
  private readonly tap: Tap
  private readonly timer: ReturnType<typeof setInterval>
  private restUntil = 0

  /**
   * Gives the vehicles their heights.
   *
   * @param link the link
   * @param terrain the heights
   * @param paceMs how long is waited between two blocks
   * @param clock the time now (ms)
   */
  constructor(
    link: Pick<VehicleLink, 'connection'>, private readonly terrain: Pick<Terrain, 'heights'>,
    private readonly paceMs = PACE_MS, private readonly clock = Date.now,
  ) {
    this.tap = new Tap(link, r => {
      void this.hear(r)
    })
    this.timer = setInterval(() => this.follow(), FOLLOW_MS).unref()
  }

  /** Gives them no more. */
  stop(): void {
    clearInterval(this.timer)
    this.tap.stop()
  }

  /** Listens to the connection there is now. */
  follow(): void {
    this.tap.follow()
  }

  /**
   * Answers a request; while one is being answered the others wait to be asked again.
   *
   * @param r a message
   */
  private async hear(r: Received): Promise<void> {
    if (!(r.message instanceof TerrainRequest) || this.clock() < this.restUntil) {
      return
    }
    // (until it is answered)
    this.restUntil = Infinity
    const known = await this.answer(r.message)
    this.restUntil = known ? 0 : this.clock() + REST_MS
  }

  /**
   * Sends the blocks of a request whose heights are all known.
   *
   * @param request the request
   * @returns whether there were any
   */
  private async answer(request: TerrainRequest): Promise<boolean> {
    const { conn } = this.tap
    const { lat, lon, gridSpacing } = request
    const all = await Promise.all(blocksOf(request.mask).map(async gridbit => (
      { gridbit, heights: await this.terrain.heights(placesOf(request, gridbit)) }
    )))
    const known = all.filter(({ heights }) => !heights.includes(null))

    for (const { gridbit, heights } of known) {
      const data = heights.map(height => Math.round(height!))
      // eslint-disable-next-line no-await-in-loop -- one after the other, for a slow radio
      await this.send(conn, Object.assign(new TerrainData(), { lat, lon, gridSpacing, gridbit, data }))
    }

    return known.length > 0
  }

  /**
   * Sends a block.
   *
   * @param conn the connection it was asked for on
   * @param block the block
   */
  private async send(conn: MavLinkConnection | null, block: TerrainData): Promise<void> {
    try {
      await conn?.send(block)
      await new Promise(resolve => {
        setTimeout(resolve, this.paceMs)
      })
    } catch {
      // the connection closed: there is nobody to tell
    }
  }
}
