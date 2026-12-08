// How high the ground is: ArduPilot's copy of NASA's SRTM heights, one file a degree square, fetched when it is first asked
// for and kept in the cache folder.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { type Heights, ownHeights } from './ownElevation'
import { type Place, heightIn, squareOf } from './srtm'

/** Where the heights come from. */
const SERVER = 'https://terrain.ardupilot.org/SRTM1'

/** How long a file may take (ms). */
const TIMEOUT_MS = 120_000

/** How long nothing is asked for again after it could not be had (ms). */
const REST_MS = 5000

/** The squares that are in memory at once. */
const AT_ONCE = 4

/** The header of a file in a ZIP, the one at its end that lists it, and the longest comment after that. */
const CENTRAL = 0x02014b50

/** How the heights are fetched and kept. */
export interface TerrainOptions {
  /** The folder of the user's cache; null keeps nothing. */
  cacheDir: string | null
  /** What the server is told of us. */
  userAgent: string
  /** Asks the server (default: Node's fetch). */
  fetch?: typeof fetch | undefined
}

/**
 * The first file in a ZIP.
 *
 * @param zip the ZIP
 * @returns what the file holds
 */
export function firstOfZip(zip: Uint8Array): Buffer {
  const b = Buffer.from(zip.buffer, zip.byteOffset, zip.length)
  const end = b.lastIndexOf('PK\u0005\u0006')
  const at = b.readUInt32LE(Math.max(0, end) + 16)
  if (end < 0 || b.readUInt32LE(at) !== CENTRAL) {
    throw new Error('not a ZIP')
  }
  const [method, size, local] = [b.readUInt16LE(at + 10), b.readUInt32LE(at + 20), b.readUInt32LE(at + 42)]
  const from = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28)
  const data = b.subarray(from, from + size)

  return method === 0 ? data : inflateRawSync(data, { maxOutputLength: 64 * 1024 * 1024 })
}

/** The heights of the ground. */
export class Terrain {
  private folder = ''
  private own: Promise<Heights[]> = Promise.resolve([])
  private readonly squares = new Map<string, Promise<Buffer | null>>()

  /**
   * The heights.
   *
   * @param options how they are fetched and kept
   */
  constructor(private readonly options: TerrainOptions) {}

  /**
   * How high the ground is at places.
   *
   * @param places the places
   * @returns the heights (m above the sea; null: not known)
   */
  heights(places: readonly Place[]): Promise<(number | null)[]> {
    return Promise.all(places.map(async place => {
      const own = await this.own
      const known = own.map(heights => heights(place)).find(height => height !== null)

      return known ?? this.ofSquare(place)
    }))
  }

  /**
   * Uses the files of a folder of the user's own, before the server's.
   *
   * @param folder the folder ('' for none)
   */
  use(folder: string): void {
    if (folder !== this.folder) {
      this.folder = folder
      this.own = ownHeights(folder)
    }
  }

  /**
   * How high the ground is at a place, by the server's squares.
   *
   * @param place the place
   * @returns the height, or null
   */
  private async ofSquare(place: Place): Promise<number | null> {
    const square = await this.square(squareOf(place))

    return square === null ? null : heightIn(square, place)
  }

  /**
   * A square, which is kept in memory for the next place in it.
   *
   * @param name its name
   * @returns its heights, or null when they can't be had
   */
  private square(name: string): Promise<Buffer | null> {
    const found = this.squares.get(name) ?? this.load(name)
    this.squares.delete(name)
    this.squares.set(name, found)
    const [oldest] = this.squares.keys()
    if (this.squares.size > AT_ONCE) {
      this.squares.delete(oldest!)
    }

    return found
  }

  /**
   * Loads a square: of the cache, else of the server.
   *
   * @param name its name
   * @returns its heights, or null
   */
  private async load(name: string): Promise<Buffer | null> {
    try {
      return firstOfZip(await this.kept(name) ?? await this.fetched(name))
    } catch {
      // Asked for again, but not for each of many places.
      setTimeout(() => this.squares.delete(name), REST_MS).unref()

      return null
    }
  }

  /**
   * A square that was kept.
   *
   * @param name its name
   * @returns its ZIP, or null
   */
  private async kept(name: string): Promise<Uint8Array | null> {
    try {
      return this.options.cacheDir === null ? null : await readFile(join(this.options.cacheDir, 'terrain', `${name}.hgt.zip`))
    } catch {
      return null
    }
  }

  /**
   * Asks the server for a square, and keeps it.
   *
   * @param name its name
   * @returns its ZIP
   */
  private async fetched(name: string): Promise<Uint8Array> {
    const response = await (this.options.fetch ?? fetch)(`${SERVER}/${name}.hgt.zip`, {
      headers: { 'user-agent': this.options.userAgent }, signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`)
    }
    const data = new Uint8Array(await response.arrayBuffer())
    await this.keep(name, data)

    return data
  }

  /**
   * Keeps a square (one that can't be kept is used all the same).
   *
   * @param name its name
   * @param data its ZIP
   */
  private async keep(name: string, data: Uint8Array): Promise<void> {
    if (this.options.cacheDir === null) {
      return
    }
    try {
      const folder = join(this.options.cacheDir, 'terrain')
      await mkdir(folder, { recursive: true })
      await writeFile(join(folder, `${name}.part`), data)
      await rename(join(folder, `${name}.part`), join(folder, `${name}.hgt.zip`))
    } catch {
      // there is no room, or no right to it
    }
  }
}
