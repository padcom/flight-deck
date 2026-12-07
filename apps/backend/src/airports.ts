// The airports of the world (OurAirports' list, which is in the public domain): fetched when they are first asked for, and kept.
import type { Airport, EarthBox } from '@flight-deck/contract'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** Where the list is. */
const ADDRESS = 'https://davidmegginson.github.io/ourairports-data/airports.csv'

/** How long the list that was kept is good for (ms). */
const FRESH_MS = 60 * 24 * 3600 * 1000

/** How long the server may take (ms). */
const TIMEOUT_MS = 60_000

/** The most that are told at once. */
const MOST = 200

/** How large each kind is. */
const RANKS: Readonly<Record<string, number>> = { heliport: 0, small_airport: 1, medium_airport: 2, large_airport: 3 }

/** Where the fields of a line are. */
const [TYPE, NAME, LAT, LON] = [2, 3, 4, 5]

/** How the list is fetched and kept. */
export interface AirportsOptions {
  /** The folder of the user's cache; null keeps nothing. */
  cacheDir: string | null
  /** What the server is told of us. */
  userAgent: string
  /** Asks a server (default: Node's fetch). */
  fetch?: typeof fetch | undefined
}

/**
 * The fields of a line.
 *
 * @param line the line
 * @returns the first few fields, without their quotes
 */
function fieldsOf(line: string): string[] {
  return [...line.matchAll(/(?:^|,)(?:"(?<quoted>(?:[^"]|"")*)"|(?<plain>[^,]*))/gu)].slice(0, LON + 1)
    .map(({ groups }) => groups!.quoted?.replaceAll('""', '"') ?? groups!.plain!)
}

/**
 * The airports of the list.
 *
 * @param csv the list
 * @returns the airports, the largest first
 */
export function readAirports(csv: string): Airport[] {
  return csv.split(/\r?\n/u).slice(1).map(fieldsOf).flatMap(fields => {
    const rank = RANKS[String(fields[TYPE])]

    return rank === undefined ? [] : [{ rank, name: fields[NAME]!, lat: Number(fields[LAT]), lon: Number(fields[LON]) }]
  }).sort((a, b) => b.rank - a.rank)
}

/** The airports. */
export class Airports {
  private list: Promise<Airport[]> | null = null

  /**
   * The airports.
   *
   * @param options how the list is fetched and kept
   */
  constructor(private readonly options: AirportsOptions) {}

  /**
   * The airports of a part of the earth.
   *
   * @param box the part
   * @returns the airports (none while the list can't be had), the largest first
   */
  async within(box: EarthBox): Promise<Airport[]> {
    this.list ??= this.load()
    const inside = ({ lat, lon }: Airport): boolean => (
      [lat >= box.south, lat <= box.north, lon >= box.west, lon <= box.east].every(Boolean)
    )

    return (await this.list).filter(inside).slice(0, MOST)
  }

  /**
   * Gets the list.
   *
   * @returns the airports
   */
  private async load(): Promise<Airport[]> {
    const csv = await this.kept(Date.now() - FRESH_MS) ?? await this.fetched() ?? await this.kept(0)
    const list = readAirports(String(csv))
    // (one that can't be had is asked for again the next time)
    this.list = list.length === 0 ? null : this.list

    return list
  }

  /**
   * The list that was kept.
   *
   * @param since it is no older than this (ms since 1970)
   * @returns the list, or null
   */
  private async kept(since: number): Promise<string | null> {
    try {
      const { mtimeMs } = await stat(this.path())

      return mtimeMs >= since ? await readFile(this.path(), 'utf8') : null
    } catch {
      return null
    }
  }

  /**
   * Fetches the list, and keeps it.
   *
   * @returns the list, or null
   */
  private async fetched(): Promise<string | null> {
    const { fetch: ask = fetch, userAgent, cacheDir } = this.options
    try {
      const response = await ask(ADDRESS, { headers: { 'user-agent': userAgent }, signal: AbortSignal.timeout(TIMEOUT_MS) })
      const csv = response.ok ? await response.text() : null
      await this.keep(cacheDir, csv)

      return csv
    } catch {
      return null
    }
  }

  /**
   * Keeps the list.
   *
   * @param folder where
   * @param csv the list
   */
  private async keep(folder: string | null, csv: string | null): Promise<void> {
    if (folder !== null && csv !== null) {
      await mkdir(folder, { recursive: true })
      await writeFile(this.path(), csv)
    }
  }

  /**
   * Where the list is kept.
   *
   * @returns the path
   */
  private path(): string {
    return join(this.options.cacheDir ?? '', 'airports.csv')
  }
}
