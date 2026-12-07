// The tiles of the maps: fetched from their server, and kept in the cache folder. One that was kept a short while ago is not
// asked for again (OpenStreetMap's usage policy wants it so), and one that can't be had now is shown as it was kept.
import type { ControlOutcome, TileResult } from '@flight-deck/contract'
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** How long a tile that was kept is not asked for again (ms). */
const FRESH_MS = 14 * 24 * 3600 * 1000

/** How long a server may take (ms). */
const TIMEOUT_MS = 15_000

/** The largest tile. */
const LARGEST = 4 * 1024 * 1024

/** The most that is kept (bytes). */
const ROOM = 500 * 1024 * 1024

/** How the address of a tile on this computer begins (never one on another: `file://host/`). */
const FILE = 'file:///'

/** What the codes of the servers' answers mean to the map. */
const CODES: Readonly<Record<number, string>> = { 400: 'BAD_REQUEST', 404: 'NOT_FOUND', 429: 'RATE_LIMITED' }

/** How the tiles are fetched and kept. */
export interface TilesOptions {
  /** The folder of the user's cache; null keeps nothing. */
  cacheDir: string | null
  /** What the servers are told of us. */
  userAgent: string
  /** Asks a server (default: Node's fetch). */
  fetch?: typeof fetch | undefined
  /** The most that is kept (bytes). */
  room?: number
}

/** A tile that was kept. */
interface Kept {
  /** The tile, or that there is none. */
  result: TileResult
  /** How long ago it was kept (ms). */
  age: number
}

/** A tile that was not kept. */
const NOT_KEPT: Kept = { result: { ok: false, code: 'OFFLINE_MISS' }, age: Infinity }

/**
 * What kind of picture a tile is, by how it begins.
 *
 * @param data the tile
 * @returns its MIME type, or null when it is no picture
 */
export function pictureType(data: Uint8Array): string | null {
  const start = Buffer.from(data.subarray(0, 12)).toString('latin1')
  const kinds: [RegExp, string][] = [
    [/^\u0089PNG/u, 'image/png'], [/^\u00ff\u00d8/u, 'image/jpeg'], [/^RIFF.{4}WEBP/su, 'image/webp'], [/^GIF8/u, 'image/gif'],
  ]

  return kinds.find(([pattern]) => pattern.test(start))?.[1] ?? null
}

/**
 * What the map is told of a tile.
 *
 * @param data the tile
 * @returns the tile, or that it is no picture
 */
function resultOf(data: Uint8Array): TileResult {
  const type = pictureType(data)

  return type === null ? { ok: false, code: 'BAD_TYPE' } : { ok: true, data, type }
}

/**
 * The tile a server answers with.
 *
 * @param response its answer
 * @returns the tile, or why not
 */
async function answerOf(response: Response): Promise<TileResult> {
  if (!response.ok) {
    return { ok: false, code: CODES[response.status] ?? 'UNAVAILABLE' }
  }
  const data = new Uint8Array(await response.arrayBuffer())

  return data.length > LARGEST ? { ok: false, code: 'TOO_BIG' } : resultOf(data)
}

/** The tiles. */
export class Tiles {
  private readonly folder: string | null
  private swept: Promise<void> | null = null

  /**
   * The tiles.
   *
   * @param options how they are fetched and kept
   */
  constructor(private readonly options: TilesOptions) {
    this.folder = options.cacheDir === null ? null : join(options.cacheDir, 'tiles')
  }

  /**
   * A tile.
   *
   * @param url its address
   * @param offline whether only a tile that was kept will do
   * @returns the tile, or why not
   */
  tile(url: string, offline: boolean): Promise<TileResult> {
    return url.startsWith(FILE) ? Tiles.own(url) : this.ofServer(url, offline)
  }

  /**
   * A tile of a server, or kept.
   *
   * @param url its address
   * @param offline whether only a tile that was kept will do
   * @returns the tile, or why not
   */
  private async ofServer(url: string, offline: boolean): Promise<TileResult> {
    this.swept ??= this.sweep()

    const kept = await this.kept(url)

    return offline || kept.age < FRESH_MS ? kept.result : this.renewed(url, kept.result)
  }

  /**
   * A tile of the server.
   *
   * @param url its address
   * @param old the tile as it was kept, if it was: for when it can't be had
   * @returns the tile, or why not
   */
  private async renewed(url: string, old: TileResult): Promise<TileResult> {
    const fetched = await this.fetched(url)

    return !fetched.ok && old.ok ? old : fetched
  }

  /**
   * Asks the server for a tile, and keeps it.
   *
   * @param url its address
   * @returns the tile, or why not
   */
  private async fetched(url: string): Promise<TileResult> {
    const result = await this.asked(url)
    if (result.ok) {
      await this.keep(url, result.data)
    }

    return result
  }

  /**
   * Asks the server for a tile.
   *
   * @param url its address
   * @returns the tile, or why not
   */
  private async asked(url: string): Promise<TileResult> {
    if (!/^https?:\/\//u.test(url)) {
      return { ok: false, code: 'BAD_REQUEST' }
    }
    try {
      return await answerOf(await (this.options.fetch ?? fetch)(url, {
        headers: { 'user-agent': this.options.userAgent }, signal: AbortSignal.timeout(TIMEOUT_MS),
      }))
    } catch {
      return { ok: false, code: 'UNAVAILABLE' }
    }
  }

  /**
   * A tile of the user's own, on this computer.
   *
   * @param url its address
   * @returns the tile, or why not
   */
  private static async own(url: string): Promise<TileResult> {
    try {
      return resultOf(new Uint8Array(await readFile(new URL(url))))
    } catch {
      return { ok: false, code: 'NOT_FOUND' }
    }
  }

  /**
   * Where a tile is kept: its address may hold a key, and is not written down.
   *
   * @param url its address
   * @param folder the folder
   * @returns the path
   */
  private static path(url: string, folder: string): string {
    return join(folder, createHash('sha256').update(url).digest('hex').slice(0, 40))
  }

  /**
   * A tile that was kept.
   *
   * @param url its address
   * @returns the tile, or that there is none
   */
  private async kept(url: string): Promise<Kept> {
    if (this.folder === null) {
      return NOT_KEPT
    }
    try {
      const path = Tiles.path(url, this.folder)
      const [data, { mtimeMs }] = await Promise.all([readFile(path), stat(path)])

      return { result: resultOf(new Uint8Array(data)), age: Date.now() - mtimeMs }
    } catch {
      return NOT_KEPT
    }
  }

  /**
   * Keeps a tile (one that can't be kept is shown all the same).
   *
   * @param url its address
   * @param data the tile
   */
  private async keep(url: string, data: Uint8Array): Promise<void> {
    if (this.folder === null) {
      return
    }
    try {
      const path = Tiles.path(url, this.folder)
      await mkdir(this.folder, { recursive: true })
      const part = `${path}.${process.hrtime.bigint()}`
      await writeFile(part, data)
      await rename(part, path)
    } catch {
      // there is no room, or no right to it
    }
  }

  /**
   * Takes every tile away that was kept.
   *
   * @returns how it went
   */
  async empty(): Promise<ControlOutcome> {
    if (this.folder !== null) {
      await rm(this.folder, { recursive: true, force: true })
    }

    return { ok: true }
  }

  /** Takes the oldest tiles away when there are too many. */
  private async sweep(): Promise<void> {
    const { folder } = this
    if (folder === null) {
      return
    }
    try {
      const files = await Promise.all((await readdir(folder)).map(async name => {
        const { size, mtimeMs } = await stat(join(folder, name))

        return { path: join(folder, name), size, mtimeMs }
      }))
      let room = this.options.room ?? ROOM
      const over = files.sort((a, b) => b.mtimeMs - a.mtimeMs).filter(({ size }) => {
        room -= size

        return room < 0
      })
      await Promise.all(over.map(({ path }) => rm(path, { force: true })))
    } catch {
      // there is no folder yet
    }
  }
}
