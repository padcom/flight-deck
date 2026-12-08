// The vehicle's files (Mission Planner's MAVFtp): listed, read, written, removed and renamed by MAVLink FTP. One thing at a time:
// the vehicle closes every session of this ground station's when another begins, the parameter download's too.
import type { ControlOutcome, FtpData, FtpList, FtpProgress, FtpSum, ParamsState } from '@flight-deck/contract'
import { FtpClient, FtpError, makeDirectory, readFile, removeTree, renamePath, writeFile } from '@flight-deck/vehicle'
import type { CalibrationLink } from './calibration'
import { DONE, refusal } from './outcomes'

/** A refusal. */
type Refused = Extract<ControlOutcome, { ok: false }>

/** The most a file holds that is read. */
const MOST = 512 * 1024 * 1024

/** The failures that have words of their own. */
const KNOWN = ['FTP_TIMEOUT', 'FTP_ABORTED', 'FTP_NOT_FOUND', 'FTP_PROTECTED', 'FTP_EXISTS', 'FTP_DIFFERS', 'FTP_UNKNOWN_COMMAND']

/** How long a checksum may take: less than the UI waits (ms). */
const SUM_MS = 25_000

/** The system's error for a card that is full, or not there (ENOSPC). */
const NO_ROOM = 28

/** What it works with. */
export interface FilesLink extends CalibrationLink {
  /** Where the parameter download is. */
  paramsState(): ParamsState
}

/**
 * Why something failed.
 *
 * @param error what was thrown
 * @returns the refusal
 */
function failed(error: unknown): Refused {
  if (!(error instanceof FtpError)) {
    throw error
  }

  const key = error.errno === NO_ROOM ? 'noRoom' : 'other'

  return refusal(`ftp.reason.${KNOWN.includes(error.code) ? error.code : key}`, { why: error.message }) as Refused
}

/** The files. */
export class VehicleFiles {
  private running: { stopper: AbortController, done: Promise<unknown> } | null = null
  /** The sequence number the next client goes on from. */
  private seq = Date.now() % 65_536

  /**
   * The files.
   *
   * @param link the link to the vehicle
   * @param tell hears how far a transfer is, and null once it is over
   */
  constructor(
    private readonly link: FilesLink,
    private readonly tell: (progress: FtpProgress | null) => void,
  ) {}

  /**
   * Waits until nothing is done.
   *
   * @returns when nothing is
   */
  async idle(): Promise<void> {
    await this.running?.done
  }

  /**
   * Whether something is being done, or the parameters are downloaded.
   *
   * @returns true when it is
   */
  private busy(): boolean {
    return this.running !== null || this.link.paramsState().kind === 'downloading'
  }

  /**
   * Does something with the files.
   *
   * @param work what
   * @returns what came of it
   */
  private async during<T>(work: (client: FtpClient) => Promise<T>): Promise<T | Refused> {
    const at = this.link.connection()
    if (at === null || this.busy()) {
      return refusal(at === null ? 'vehicle.notConnected' : 'ftp.reason.busy') as Refused
    }
    const stopper = new AbortController()
    const unhook = at.conn.onClose(() => {
      stopper.abort()

      return Promise.resolve()
    })
    const client = new FtpClient(at.conn, at.target, { signal: stopper.signal, seq: this.seq })
    const done = this.guarded(work(client))
    this.running = { stopper, done }
    const result = await done
    this.seq = client.nextSeq()
    unhook()
    this.running = null
    this.tell(null)

    return result
  }

  /**
   * What came of something, or why it failed.
   *
   * @param work it
   * @returns what came of it
   */
  private async guarded<T>(work: Promise<T>): Promise<T | Refused> {
    try {
      return await work
    } catch (error) {
      return failed(error)
    }
  }

  /**
   * Lists a directory.
   *
   * @param path the directory
   * @returns its entries, or why not
   */
  list(path: string): Promise<FtpList> {
    return this.during<FtpList>(async client => {
      const entries = await client.listDirectory(path)

      return {
        ok: true,
        entries: entries.filter(e => !['.', '..'].includes(e.name))
          .map(({ name, directory, size, time }) => ({ name, directory, size, time })),
      }
    })
  }

  /**
   * Reads a file.
   *
   * @param path the file
   * @returns what it holds, or why not
   */
  read(path: string): Promise<FtpData> {
    return this.during<FtpData>(async client => {
      const progress = (bytes: number, total: number): void => this.tell({ path, bytes, total })
      const { data } = await readFile(client, path, { maxBytes: MOST, deadlineMs: 0, progress })

      return { ok: true, data }
    })
  }

  /**
   * A file's checksum, as the vehicle works it out.
   *
   * @param path the file
   * @returns it, or why not
   */
  sum(path: string): Promise<FtpSum> {
    return this.during<FtpSum>(async client => ({ ok: true, sum: await client.calcCrc32(path, SUM_MS) }))
  }

  /**
   * Writes a file.
   *
   * @param path the file
   * @param data what it is to hold
   * @returns how it went
   */
  write(path: string, data: Uint8Array): Promise<ControlOutcome> {
    return this.change(client => writeFile(client, path, data, bytes => {
      this.tell({ path, bytes, total: data.length })
    }))
  }

  /**
   * Removes a file, or a directory and all that is in it.
   *
   * @param path it
   * @param directory whether it is a directory
   * @returns how it went
   */
  remove(path: string, directory: boolean): Promise<ControlOutcome> {
    return this.change(client => removeTree(client, path, directory))
  }

  /**
   * Makes a directory.
   *
   * @param path the directory
   * @returns how it went
   */
  mkdir(path: string): Promise<ControlOutcome> {
    return this.change(client => makeDirectory(client, path))
  }

  /**
   * Renames something.
   *
   * @param from what it is called
   * @param to what it is to be called
   * @returns how it went
   */
  rename(from: string, to: string): Promise<ControlOutcome> {
    return this.change(client => renamePath(client, from, to))
  }

  /**
   * Changes files.
   *
   * @param work how
   * @returns how it went
   */
  private change(work: (client: FtpClient) => Promise<void>): Promise<ControlOutcome> {
    if (this.link.vehicle().heartbeat?.armed !== false) {
      return Promise.resolve(refusal('ftp.reason.armed'))
    }

    return this.during<ControlOutcome>(async client => {
      await work(client)

      return DONE
    })
  }

  /**
   * Stops what is done.
   *
   * @returns done
   */
  stop(): ControlOutcome {
    this.running?.stopper.abort()

    return DONE
  }
}
