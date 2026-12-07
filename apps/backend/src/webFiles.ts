// Files of the web: those the user names, and ArduPilot's of the ground's heights.
import { gunzipSync } from 'node:zlib'

/** Where ArduPilot's files of the heights are: 100 m apart, and 30 m. */
const SERVER = 'https://terrain.ardupilot.org'

/** How long a file may take (ms). */
const TIMEOUT_MS = 25_000

/** How large one may be. */
const MOST = 32 * 1024 * 1024

/** How files are fetched. */
export interface WebOptions {
  /** What the servers are told of us. */
  userAgent: string
  /** Asks a server (default: Node's fetch). */
  fetch?: typeof fetch | undefined
}

/**
 * A file.
 *
 * @param url where it is
 * @param options how it is fetched
 * @returns the file, or null when it can't be had
 */
export async function fileOf(url: string, options: WebOptions): Promise<Uint8Array | null> {
  try {
    const response = await (options.fetch ?? fetch)(url, {
      headers: { 'user-agent': options.userAgent }, signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    const data = await response.arrayBuffer()

    return [response.ok, data.byteLength <= MOST].every(Boolean) ? new Uint8Array(data) : null
  } catch {
    return null
  }
}

/**
 * ArduPilot's files of the ground's heights.
 *
 * @param squares the squares of a degree (N52E021)
 * @param fine whether the heights are 30 m apart, not 100
 * @param options how they are fetched
 * @returns those there are
 */
export async function cardFiles(
  squares: readonly string[], fine: boolean, options: WebOptions,
): Promise<{ name: string, data: Uint8Array }[]> {
  const known = squares.filter(square => /^[NS]\d{2}[EW]\d{3}$/u.test(square))
  const all = await Promise.all(known.map(async square => {
    const packed = await fileOf(`${SERVER}/tilesdat${fine ? 1 : 3}/${square}.DAT.gz`, options)

    return packed === null ? [] : [{ name: `${square}.DAT`, data: new Uint8Array(gunzipSync(packed)) }]
  }))

  return all.flat()
}
