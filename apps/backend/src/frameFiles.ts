// The parameter files of ready-made frames, which ArduPilot keeps with its source.

/** Where the list of them is, and where they are. */
const LIST = 'https://api.github.com/repos/ArduPilot/ardupilot/contents/Tools/Frame_params'
const FILES = 'https://raw.githubusercontent.com/ArduPilot/ardupilot/master/Tools/Frame_params'

/** How long the server may take (ms). */
const TIMEOUT_MS = 30_000

/** The files. */
export class FrameFiles {
  /**
   * The files.
   *
   * @param userAgent what the server is told of us
   * @param fetcher asks it (default: Node's fetch)
   */
  constructor(private readonly userAgent: string, private readonly fetcher?: typeof fetch) {}

  /**
   * The names of the files.
   *
   * @returns them (none when the server doesn't answer)
   */
  async list(): Promise<string[]> {
    try {
      const entries = JSON.parse(await this.ask(LIST)) as { name: string }[]

      return entries.map(({ name }) => name).filter(name => /\.param$/u.test(name))
    } catch {
      return []
    }
  }

  /**
   * A file.
   *
   * @param name its name
   * @returns its text, or null when it can't be had
   */
  async read(name: string): Promise<string | null> {
    try {
      return await this.ask(`${FILES}/${encodeURIComponent(name)}`)
    } catch {
      return null
    }
  }

  /**
   * Asks the server.
   *
   * @param url the address
   * @returns its answer
   */
  private async ask(url: string): Promise<string> {
    const response = await (this.fetcher ?? fetch)(url, {
      headers: { 'user-agent': this.userAgent }, signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`)
    }

    return response.text()
  }
}
