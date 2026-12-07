// The recordings of the links (tlogs, as Mission Planner makes): each link to a vehicle is recorded, from its beginning to its
// end, in a folder of this computer's. The simulator and recordings that are played are not.
import type { FtpData, LinkTarget, Recording } from '@flight-deck/contract'
import { type ByteStream, TlogTap } from '@flight-deck/mavlink'
import { createTlog } from '@flight-deck/transports'
import { mkdir, readFile, readdir, stat } from 'node:fs/promises'
import { basename, isAbsolute, join } from 'node:path'
import type { StreamOpener } from './link'
import { refusal } from './outcomes'

/** The links that are recorded. */
const RECORDED = new Set<LinkTarget['kind']>(['udp', 'udpout', 'tcp', 'serial', 'ws'])

/**
 * The name of a recording that begins now.
 *
 * @param now the time now
 * @returns the name
 */
function nameOf(now: Date): string {
  const two = (n: number): string => String(n).padStart(2, '0')
  const day = [now.getFullYear(), two(now.getMonth() + 1), two(now.getDate())].join('-')

  return `${day} ${[now.getHours(), now.getMinutes(), now.getSeconds()].map(two).join('-')}.tlog`
}

/** A stream that is recorded until it is closed. */
class RecordedStream extends TlogTap {
  /** Closes the stream and the recording. */
  override close(): void {
    super.close()
    void this.end()
  }

  /** Ends the recording: one that could not be written must not break the link. */
  private async end(): Promise<void> {
    try {
      await this.recorder.close()
    } catch {
      // what could be written was
    }
  }
}

/** The recordings. */
export class Recordings {
  /** Where they are. */
  private folder: string | null

  /**
   * The recordings.
   *
   * @param own the app's own folder of them (null: nothing is recorded)
   */
  constructor(private readonly own: string | null) {
    this.folder = own
  }

  /**
   * Keeps them in another folder.
   *
   * @param folder the folder ('' for the app's own; anything but a whole path too)
   */
  use(folder: string): void {
    this.folder = isAbsolute(folder) && this.own !== null ? folder : this.own
  }

  /**
   * An opener whose links are recorded.
   *
   * @param open opens a link
   * @returns the opener
   */
  recorded(open: StreamOpener): StreamOpener {
    return async target => {
      const stream = await open(target)

      return this.folder === null || !RECORDED.has(target.kind) ? stream : this.tapped(stream, this.folder)
    }
  }

  /**
   * The recordings there are.
   *
   * @returns them, the newest first
   */
  async list(): Promise<Recording[]> {
    const names = await this.names()
    const all = await Promise.all(names.map(async name => {
      const { size, mtimeMs } = await stat(join(this.folder!, name))

      return { name, size, time: mtimeMs }
    }))

    return all.sort((a, b) => b.time - a.time)
  }

  /**
   * Reads one.
   *
   * @param name its name
   * @returns what it holds, or why not
   */
  async read(name: string): Promise<FtpData> {
    const names = await this.names()
    if (!names.includes(name)) {
      return refusal('logs.reason.noSuch') as Extract<FtpData, { ok: false }>
    }

    return { ok: true, data: new Uint8Array(await readFile(join(this.folder!, basename(name)))) }
  }

  /**
   * The names of the recordings.
   *
   * @returns them
   */
  private async names(): Promise<string[]> {
    try {
      return this.folder === null ? [] : (await readdir(this.folder)).filter(name => name.endsWith('.tlog'))
    } catch {
      return []
    }
  }

  /**
   * A stream that is recorded (or, when it can't be, as it was: the link matters more).
   *
   * @param stream the stream
   * @param folder where the recording goes
   * @returns the stream
   */
  private async tapped(stream: ByteStream, folder: string): Promise<ByteStream> {
    try {
      await mkdir(folder, { recursive: true })

      return new RecordedStream(stream, await createTlog(join(folder, nameOf(new Date()))))
    } catch {
      return stream
    }
  }
}
