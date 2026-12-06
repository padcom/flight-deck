// A `.tlog` file read back: `TlogFile` indexes the records of a file once (with `TlogReader`, so it skips what is no
// record and stops at the last whole record of a file that was cut) and then reads them in order or from anywhere
// (`seek`); `TlogPlayer` gives them with the timing they were recorded with, at a chosen speed.
//
// The time of a recording is not always straight (see `TlogReader`): a timestamp may step back a little (jitter), or
// step back or jump forward far (a new segment: a clock that was set, a recording appended to another). Playback has its
// own time line, the POSITION: microseconds from the first record, which never goes back. Within a segment it grows with
// the timestamps (a step back is no time at all); a new segment follows the one before it at once. `duration` is the
// position of the last record, and `seek` takes a position.
//
// The file itself is a `TlogSource` (this package is pure): `openTlog` in @flight-deck/transports opens one on disk.
import type { ByteStream } from './stream'
import { delay } from './timers'
import { TLOG_TIMESTAMP_LENGTH, type TlogReader, type TlogRecord, type TlogReport } from './tlog'

/** How much of the file is read at a time (bytes). */
const BLOCK = 65_536

/** The longest a player sleeps before it looks again at its speed and position (ms). */
const NAP_MS = 100

/** What `waitUntilDue` gives when the player was moved while it waited. */
const MOVED = 'moved'

/** A file read from anywhere: what `TlogFile` needs of one (Pikoc's `std/fs` `File`). */
export interface TlogSource {
  /** Up to `n` bytes from the current position; null at the end of the file. */
  read(n: number): Promise<Uint8Array | null>
  /** Moves to byte `position` (from the start). */
  seek(position: number): Promise<void>
  /** Closes the file (twice is fine). */
  close(): Promise<void>
}

/** What a `TlogEntry` is made of (the constructor's argument). */
export interface TlogEntryParts {
  /** Its place in the file. */
  index: number
  /** Microseconds since 1970, as recorded. */
  timeUs: number
  /** Microseconds from the first record on the playback time line. */
  positionUs: number
  /** The segment it is in. */
  segment: number
  /** The frame. */
  frame: Uint8Array
}

/** A record of a file: where it is in the recording and its frame. */
export class TlogEntry {
  /** Its place in the file: 0 for the first record. */
  readonly index: number
  /** Microseconds since 1970, as recorded. */
  readonly timeUs: number
  /** Microseconds from the first record on the playback time line (see the top of this file). */
  readonly positionUs: number
  /** The segment of the recording it is in (`TlogRecord.segment`). */
  readonly segment: number
  /** The frame, as it was on the wire. */
  readonly frame: Uint8Array

  /**
   * An entry.
   *
   * @param parts what it is made of
   */
  constructor(parts: TlogEntryParts) {
    this.index = parts.index
    this.timeUs = parts.timeUs
    this.positionUs = parts.positionUs
    this.segment = parts.segment
    this.frame = parts.frame
  }
}

/** A recording in a file, indexed: what `TlogReader` found in it, read from anywhere. */
export class TlogFile {
  private readonly times: number[] = []
  private readonly positions: number[] = []
  private readonly segments: number[] = []
  private readonly offsets: number[] = []
  private readonly lengths: number[] = []
  /** The next record `next` gives, and one more at every seek (a read under way when it moved does not move it on). */
  private cursor = 0
  private seeks = 0
  /** The bytes of the file from `blockAt` on, as last read. */
  private block = new Uint8Array(0)
  private blockAt = 0

  /**
   * A recording, not indexed yet (`scan` does that; `openTlog` does both).
   *
   * @param path where it is (for messages)
   * @param file the file
   * @param reader the reader that indexes it
   */
  constructor(readonly path: string, private readonly file: TlogSource, private readonly reader: TlogReader) {}

  /**
   * What the reader found: records, bytes skipped, `cutEnd` for a file that ends in the middle of a record, and so on.
   *
   * @returns the report
   */
  get report(): TlogReport {
    return this.reader.report
  }

  /**
   * The records.
   *
   * @returns how many
   */
  get count(): number {
    return this.times.length
  }

  /**
   * The position of the last record (microseconds from the first); 0 for a file with one record or none.
   *
   * @returns the duration (µs)
   */
  get duration(): number {
    return this.positions.at(-1) ?? 0
  }

  /**
   * The index of the record `next` gives (`count` at the end).
   *
   * @returns the index
   */
  get index(): number {
    return this.cursor
  }

  /**
   * The time of record `i`.
   *
   * @param i the index
   * @returns microseconds since 1970
   */
  timeAt(i: number): number {
    return this.times[i]!
  }

  /**
   * The position of record `i`.
   *
   * @param i the index
   * @returns microseconds from the first record
   */
  positionAt(i: number): number {
    return this.positions[i]!
  }

  /**
   * Where record `i` (its timestamp) begins in the file.
   *
   * @param i the index
   * @returns the byte offset
   */
  offsetOf(i: number): number {
    return this.offsets[i]!
  }

  /** Reads the file through and indexes its records (`openTlog` does this, once). */
  async scan(): Promise<void> {
    let latest = 0
    // eslint-disable-next-line no-await-in-loop -- one block after the other
    for (let chunk = await this.file.read(BLOCK); chunk !== null; chunk = await this.file.read(BLOCK)) {
      this.reader.push(chunk)
      latest = this.take(latest)
    }
    this.reader.finish()
    this.take(latest)
  }

  /**
   * Indexes the records the reader has whole.
   *
   * @param latestBefore the latest time of the segment so far
   * @returns the latest time of the segment after them
   */
  private take(latestBefore: number): number {
    let latest = latestBefore
    for (let rec = this.reader.next(); rec !== null; rec = this.reader.next()) {
      const [position, after] = this.place(rec, latest)
      latest = after
      this.times.push(rec.timeUs)
      this.positions.push(position)
      this.segments.push(rec.segment)
      this.offsets.push(rec.offset)
      this.lengths.push(rec.frame.length)
    }

    return latest
  }

  /**
   * Where a record goes on the playback time line.
   *
   * @param rec the record
   * @param latest the latest time of the segment so far
   * @returns its position, and the latest time of the segment with it
   */
  private place(rec: TlogRecord, latest: number): [number, number] {
    const n = this.times.length
    if (n === 0) {
      return [0, rec.timeUs]
    }
    const position = this.positions[n - 1]!
    if (rec.segment !== this.segments[n - 1]) {
      return [position, rec.timeUs]
    }

    return rec.timeUs > latest ? [position + rec.timeUs - latest, rec.timeUs] : [position, latest]
  }

  /**
   * The first record at or after `positionUs` (`count` when there is none).
   *
   * @param positionUs the position (µs from the first record)
   * @returns its index
   */
  indexAt(positionUs: number): number {
    let lo = 0
    let hi = this.positions.length
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2)
      if (this.positions[mid]! < positionUs) {
        lo = mid + 1
      } else {
        hi = mid
      }
    }

    return lo
  }

  /**
   * Makes `next` give the first record at or after `positionUs` (microseconds from the first record).
   *
   * @param positionUs the position
   * @returns its index
   */
  seek(positionUs: number): number {
    this.cursor = this.indexAt(positionUs)
    this.seeks += 1

    return this.cursor
  }

  /**
   * Makes `next` give record `i` (0 to `count`).
   *
   * @param i the index
   */
  seekIndex(i: number): void {
    this.cursor = Math.min(Math.max(i, 0), this.times.length)
    this.seeks += 1
  }

  /**
   * Record `i` (0 to `count - 1`), read from the file.
   *
   * @param i the index
   * @returns the entry
   */
  async entry(i: number): Promise<TlogEntry> {
    const from = this.offsets[i]! + TLOG_TIMESTAMP_LENGTH
    const frame = await this.bytesAt(from, this.lengths[i]!)

    return new TlogEntry({ index: i, timeUs: this.times[i]!, positionUs: this.positions[i]!, segment: this.segments[i]!, frame })
  }

  /**
   * The next record.
   *
   * @returns the entry, or null at the end
   */
  async next(): Promise<TlogEntry | null> {
    if (this.cursor >= this.times.length) {
      return null
    }
    const at = this.cursor
    const before = this.seeks
    const e = await this.entry(at)
    if (this.seeks === before) {
      this.cursor = at + 1
    }

    return e
  }

  /**
   * `n` bytes of the file at `from`, from the block that holds them (read again when it does not).
   *
   * @param from where
   * @param n how many
   * @returns the bytes
   */
  private async bytesAt(from: number, n: number): Promise<Uint8Array> {
    if (from < this.blockAt || from + n > this.blockAt + this.block.length) {
      await this.readBlock(from, n)
    }

    return this.block.slice(from - this.blockAt, from - this.blockAt + n)
  }

  /**
   * Reads the block at `from`: at least `n` bytes. Throws when the file is shorter than when it was indexed.
   *
   * @param from where
   * @param n how many at least
   */
  private async readBlock(from: number, n: number): Promise<void> {
    await this.file.seek(from)
    const read = new Uint8Array(Math.max(n, BLOCK))
    let got = 0
    while (got < read.length) {
      // eslint-disable-next-line no-await-in-loop -- one read after the other
      const chunk = await this.file.read(read.length - got)
      if (chunk === null) {
        break
      }
      read.set(chunk, got)
      got += chunk.length
    }

    if (got < n) {
      throw new Error(`${this.path}: the file is shorter than when it was indexed (byte ${from + n})`)
    }
    this.block = read.slice(0, got)
    this.blockAt = from
  }

  /** Closes the file (twice is fine). */
  async close(): Promise<void> {
    await this.file.close()
  }
}

/** The options of a player. */
export interface TlogPlayerOptions {
  /** How fast: 1.0 as recorded, 2.0 twice as fast, 0.5 half (default 1.0; more than 0). */
  speed?: number
  /** Milliseconds on a monotonic clock (default `performance.now()`); replaceable, for tests. */
  clock?: () => number
  /** A sleep of `ms` milliseconds that an abort cuts short (default `delay`); replaceable, for tests. */
  sleep?: (ms: number, signal: AbortSignal | null) => Promise<void>
}

/**
 * How long to nap for a wait of `wait` ms.
 *
 * @param wait the time until the next record is due (ms)
 * @returns the nap (ms)
 */
function napMs(wait: number): number {
  return wait > NAP_MS ? NAP_MS : Math.trunc(wait) + 1
}

/**
 * Gives the records of a file with the timing they were recorded with, `speed` times as fast. The first record goes at
 * once, each other one when its position is reached; a player that falls behind (a slow receiver) catches up by giving
 * what is late at once, it does not drift. Speed and position can be changed while it plays.
 */
export class TlogPlayer {
  private readonly clock: () => number
  private readonly sleep: (ms: number, signal: AbortSignal | null) => Promise<void>
  private rate: number
  /** The playback position `anchorPos` was at the clock's `anchorMs`. */
  private anchorMs = 0
  private anchorPos = 0
  /** One more at every `seek`: a record fetched before it is not given. */
  private moves = 0
  /** Records given. */
  played = 0

  /**
   * A player.
   *
   * @param file the recording
   * @param options speed, clock and sleep
   */
  constructor(readonly file: TlogFile, options: TlogPlayerOptions = {}) {
    const o = { speed: 1, clock: (): number => performance.now(), sleep: delay, ...options }
    this.clock = o.clock
    this.sleep = o.sleep
    this.rate = o.speed > 0 ? o.speed : 1
  }

  /**
   * The time on the clock.
   *
   * @returns ms
   */
  private now(): number {
    return this.clock()
  }

  /**
   * The speed: 1.0 is as recorded.
   *
   * @returns the speed
   */
  get speed(): number {
    return this.rate
  }

  /**
   * Changes the speed from now on (the position reached so far stays).
   *
   * @param s the speed
   * @returns false, and nothing changes, unless `s` is more than 0
   */
  setSpeed(s: number): boolean {
    if (!(s > 0)) {
      return false
    }
    const at = this.now()
    this.anchorPos = this.positionAt(at)
    this.anchorMs = at
    this.rate = s

    return true
  }

  /**
   * The playback position at `at` on the clock.
   *
   * @param at the clock (ms)
   * @returns microseconds from the first record
   */
  private positionAt(at: number): number {
    return this.anchorPos + Math.trunc((at - this.anchorMs) * 1000 * this.rate)
  }

  /**
   * Anchors the time line at record `i` (the end when there is none), now.
   *
   * @param i the index
   */
  private anchor(i: number): void {
    this.anchorPos = i < this.file.count ? this.file.positionAt(i) : this.file.duration
    this.anchorMs = this.now()
  }

  /**
   * Goes on from the first record at or after `positionUs`, now.
   *
   * @param positionUs the position (µs from the first record)
   * @returns its index
   */
  seek(positionUs: number): number {
    const i = this.file.seek(positionUs)
    this.moves += 1
    this.anchor(i)

    return i
  }

  /**
   * The records from the file's position on, each when it is due, until the end or until `signal` aborts.
   *
   * @param signal stops it
   * @yields {TlogEntry} each record, when it is due
   */
  async* entries(signal: AbortSignal | null = null): AsyncGenerator<TlogEntry> {
    this.anchor(this.file.index)

    // eslint-disable-next-line no-await-in-loop -- one record after the other
    for (let e = await this.nextDue(signal); e !== null; e = await this.nextDue(signal)) {
      this.played += 1
      yield e
    }
  }

  /**
   * The next record, once it is due (a record fetched before a seek is dropped).
   *
   * @param signal stops it
   * @returns the record, or null at the end or once `signal` aborted
   */
  private async nextDue(signal: AbortSignal | null): Promise<TlogEntry | null> {
    for (;;) {
      const before = this.moves
      // eslint-disable-next-line no-await-in-loop -- one record after the other
      const e = await this.fetch(signal)
      // eslint-disable-next-line no-await-in-loop -- one record after the other
      const due = e === null ? null : await this.waitUntilDue(e, before, signal)
      if (due !== MOVED) {
        return due
      }
    }
  }

  /**
   * The next record of the file, unless `signal` aborted.
   *
   * @param signal stops it
   * @returns the record, or null
   */
  private fetch(signal: AbortSignal | null): Promise<TlogEntry | null> {
    if (signal?.aborted) {
      return Promise.resolve(null)
    }

    return this.file.next()
  }

  /**
   * Waits until `entry` is due.
   *
   * @param entry the record
   * @param before the moves when it was fetched
   * @param signal stops it
   * @returns the record when it is due, `MOVED` when the player was moved meanwhile, null when `signal` aborted
   */
  private async waitUntilDue(
    entry: TlogEntry, before: number, signal: AbortSignal | null,
  ): Promise<TlogEntry | null | typeof MOVED> {
    while (this.moves === before) {
      const wait = (entry.positionUs - this.positionAt(this.now())) / 1000 / this.rate
      if (wait <= 0) {
        return entry
      }
      // eslint-disable-next-line no-await-in-loop -- one nap after the other
      if (!(await this.nap(napMs(wait), signal))) {
        return null
      }
    }

    return MOVED
  }

  /**
   * Sleeps.
   *
   * @param ms how long
   * @param signal cuts it short
   * @returns false when `signal` aborted
   */
  private async nap(ms: number, signal: AbortSignal | null): Promise<boolean> {
    try {
      await this.sleep(ms, signal)
    } catch {
      return false
    }

    return signal?.aborted !== true
  }

  /**
   * Calls `deliver` with every record when it is due (see `entries`).
   *
   * @param deliver takes each record
   * @param signal stops it
   * @returns the count given
   */
  async play(deliver: (e: TlogEntry) => void, signal: AbortSignal | null = null): Promise<number> {
    let n = 0
    for await (const e of this.entries(signal)) {
      deliver(e)
      n += 1
    }

    return n
  }

  /**
   * Writes every frame to `stream` when it is due (a `MemoryStream` with a `MavLinkConnection` on its other end replays
   * the recording to an application). The stream is not closed.
   *
   * @param stream where to
   * @param signal stops it
   * @returns the count written
   */
  async playTo(stream: ByteStream, signal: AbortSignal | null = null): Promise<number> {
    let n = 0
    for await (const e of this.entries(signal)) {
      await stream.write(e.frame)
      n += 1
    }

    return n
  }
}
