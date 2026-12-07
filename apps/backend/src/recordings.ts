// The recordings of the links (tlogs, as Mission Planner makes): each link to a vehicle is recorded, from its beginning to its
// end, in a folder of this computer's. The simulator and recordings that are played are not.
import type { FtpData, LinkTarget, Recording } from '@flight-deck/contract'
import { type ByteStream, Heartbeat, TlogReader, type TlogRecord, TlogTap, defaultRegistry } from '@flight-deck/mavlink'
import { createTlog } from '@flight-deck/transports'
import { type WriteStream, createWriteStream } from 'node:fs'
import { mkdir, open as openFile, readFile, readdir, stat } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import type { StreamOpener } from './link'
import { refusal } from './outcomes'

/** The files that are logs. */
const LOG = /\.(?:r?tlog|bin)$/iu

/** How many, the newest of all, are looked into. */
const LOOKED = 200

/** How much of a recording's beginning and end is read to tell how long it is, and of what. */
const ENDS = 65_536

/** A log that was not looked into. */
const UNKNOWN: Pick<Recording, 'seconds' | 'vehicle'> = { seconds: null, vehicle: null }

/**
 * The records in a part of a recording.
 *
 * @param bytes the part
 * @returns the records
 */
function recordsIn(bytes: Uint8Array): TlogRecord[] {
  const reader = new TlogReader()
  reader.push(bytes)
  reader.finish()
  const records: TlogRecord[] = []
  for (let record = reader.next(); record !== null; record = reader.next()) {
    records.push(record)
  }

  return records
}

/**
 * The beginning and the end of a file.
 *
 * @param path the file
 * @param size its size
 * @returns the bytes of both
 */
async function endsOf(path: string, size: number): Promise<[Uint8Array, Uint8Array]> {
  const file = await openFile(path)

  try {
    const [first, last] = [new Uint8Array(Math.min(ENDS, size)), new Uint8Array(Math.min(ENDS, size))]
    await file.read(first, 0, first.length, 0)
    await file.read(last, 0, last.length, size - last.length)

    return [first, last]
  } finally {
    await file.close()
  }
}

/**
 * The vehicle of records.
 *
 * @param records the records
 * @returns its MAV_TYPE; null when they do not say
 */
function vehicleIn(records: readonly TlogRecord[]): number | null {
  const beats = records.filter(record => record.msgid === Heartbeat.MSG_ID && record.compid === 1)
  const [first] = beats.map(record => defaultRegistry().get(record.msgid)!.decode(record.payload()))

  return first instanceof Heartbeat ? first.type : null
}

/**
 * How long a recording is, and of what vehicle.
 *
 * @param path the file
 * @param size its size
 * @returns what is known
 */
async function lookedInto(path: string, size: number): Promise<typeof UNKNOWN> {
  if (!/\.r?tlog$/iu.test(path)) {
    return UNKNOWN
  }

  try {
    const [first, last] = (await endsOf(path, size)).map(recordsIn) as [TlogRecord[], TlogRecord[]]

    return { seconds: (last.at(-1)!.timeUs - first[0]!.timeUs) / 1e6, vehicle: vehicleIn(first) }
  } catch {
    return UNKNOWN
  }
}

/** The links that are recorded. */
const RECORDED = new Set<LinkTarget['kind']>(['udp', 'udpout', 'tcp', 'serial', 'ws', 'ble'])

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

/** A stream whose incoming bytes are kept as they come. */
class RawStream implements ByteStream {
  /**
   * A stream.
   *
   * @param stream the stream it passes the bytes to and from
   * @param file where they are kept
   */
  constructor(private readonly stream: ByteStream, private readonly file: WriteStream) {
    // (a file that can't be written must not break the link)
    file.on('error', () => undefined)
  }

  /**
   * The next bytes.
   *
   * @returns the bytes, or null once the stream has ended
   */
  async read(): Promise<Uint8Array | null> {
    const bytes = await this.stream.read()
    if (bytes !== null) {
      this.file.write(Uint8Array.from(bytes))
    }

    return bytes
  }

  /**
   * Writes to the stream.
   *
   * @param bytes the bytes
   * @returns once they are written
   */
  async write(bytes: Uint8Array): Promise<void> {
    await this.stream.write(bytes)
  }

  /** Closes the stream and the file. */
  close(): void {
    this.stream.close()
    this.file.end()
  }
}

/** The recordings. */
export class Recordings {
  /** Where they are. */
  private folder: string | null

  /** Whether what comes is kept as it comes, too. */
  private raw = false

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
   * @param raw whether what comes is kept as it comes, too
   */
  use(folder: string, raw = false): void {
    this.raw = raw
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
    const newest = all.sort((a, b) => b.time - a.time)
    const known = await Promise.all(newest.slice(0, LOOKED).map(({ name, size }) => lookedInto(join(this.folder!, name), size)))

    return newest.map((one, i) => ({ ...one, ...known[i] ?? UNKNOWN }))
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

    return { ok: true, data: new Uint8Array(await readFile(join(this.folder!, name))) }
  }

  /**
   * The names of the recordings.
   *
   * @returns them
   */
  private async names(): Promise<string[]> {
    try {
      return this.folder === null ? [] : (await readdir(this.folder, { recursive: true })).filter(name => LOG.test(name))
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

      const path = join(folder, nameOf(new Date()))
      const inner = this.raw ? new RawStream(stream, createWriteStream(path.replace(/tlog$/u, 'rlog'))) : stream

      return new RecordedStream(inner, await createTlog(path))
    } catch {
      return stream
    }
  }
}
