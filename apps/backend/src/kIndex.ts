// How disturbed the earth's magnetic field is, as NOAA says it.

/** Where that is said. */
const URL = 'https://services.swpc.noaa.gov/text/wwv.txt'

/** How long it may take (ms). */
const TIMEOUT_MS = 15_000

/**
 * The K-index.
 *
 * @param options how it is asked for
 * @param options.userAgent what the server is told of us
 * @param options.fetch asks the server (default: Node's fetch)
 * @returns it (0 to 9), or null when it can't be had
 */
export async function kIndex(options: { userAgent: string, fetch?: typeof fetch | undefined }): Promise<number | null> {
  try {
    const response = await (options.fetch ?? fetch)(URL, {
      headers: { 'user-agent': options.userAgent }, signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    const said = /K-index at .+ was (?<index>\d+(?:\.\d+)?)/u.exec(await response.text())

    return said === null ? null : Number(said.groups!.index)
  } catch {
    return null
  }
}
