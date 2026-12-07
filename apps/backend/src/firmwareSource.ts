// ArduPilot's firmware server: its manifest (kept while the backend runs, asked for again after an hour) and its files. Only
// a file the manifest has is ever fetched.
import { gunzip } from 'node:zlib'
import { promisify } from 'node:util'
import { type FirmwareBuild, type PeripheralBuild, peripheralOf, readManifest, readPeripherals } from '@flight-deck/firmware'

/** ArduPilot's firmware server. */
export const FIRMWARE_SERVER = 'https://firmware.ardupilot.org/'

/** How long the manifest is used before it is asked for again (ms). */
const KEEP_MS = 3_600_000

/** How long a download may take (ms): the manifest's request has to be answered within the UI's 30 s. */
const TIMEOUT_MS = 25_000

/** The most a file may be (bytes), the manifest unpacked. */
const MAX_BYTES = 268_435_456

/** How the firmware is fetched. */
export interface FirmwareSourceOptions {
  /** How to ask the server (default: Node's fetch). */
  fetch?: typeof fetch
  /** The server, ending in `/` (default: ArduPilot's). */
  server?: string | undefined
  /** The clock (ms since 1970). */
  clock?: () => number
}

/** ArduPilot's firmware, from its server. */
export class FirmwareSource {
  private readonly options: Required<FirmwareSourceOptions> & { server: string }
  private kept: { builds: FirmwareBuild[], peripherals: PeripheralBuild[], at: number } | null = null

  /**
   * A source.
   *
   * @param options how the firmware is fetched
   */
  constructor(options: FirmwareSourceOptions = {}) {
    const { server = FIRMWARE_SERVER, ...rest } = options
    this.options = { fetch: globalThis.fetch, clock: Date.now, ...rest, server }
  }

  /**
   * Every build there is; throws when the server does not say.
   *
   * @returns the builds
   */
  async builds(): Promise<FirmwareBuild[]> {
    if (this.kept === null || this.options.clock() - this.kept.at > KEEP_MS) {
      const packed = await this.get(`${this.options.server}manifest.json.gz`)
      const text = await promisify(gunzip)(packed, { maxOutputLength: MAX_BYTES })
      const manifest = text.toString('utf8')
      this.kept = { builds: readManifest(manifest), peripherals: readPeripherals(manifest), at: this.options.clock() }
    }

    return this.kept.builds
  }

  /**
   * A firmware file; throws when the manifest has no such file, or the server does not give it.
   *
   * @param url where it is
   * @returns its text
   */
  async file(url: string): Promise<string> {
    if (!(await this.builds()).some(build => build.url === url)) {
      throw new Error('the server has no such firmware')
    }

    return (await this.get(url)).toString('utf8')
  }

  /**
   * The firmware of a device on the CAN bus; throws when the server does not give it.
   *
   * @param name the device's name
   * @returns the firmware, or null when there is none for it
   */
  async peripheral(name: string): Promise<Uint8Array | null> {
    await this.builds()
    const build = peripheralOf(this.kept!.peripherals, name)

    return build === undefined ? null : new Uint8Array(await this.get(build.url))
  }

  /**
   * Asks the server for a file.
   *
   * @param url where it is
   * @returns its bytes
   */
  private async get(url: string): Promise<Buffer> {
    const res = await this.options.fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (!res.ok) {
      throw new Error(`the server answered ${res.status}`)
    }

    return Buffer.from(await res.arrayBuffer())
  }
}
