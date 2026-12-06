// Recording a link as a `.tlog` while it runs: for every frame an 8-byte big-endian timestamp in microseconds since 1970
// (Unix time), then the frame exactly as it was on the wire, the format `TlogReader` reads (and every ground station
// writes).
//
// A `TlogRecorder` takes frames one at a time (`write`, never waits) and hands them to a sink (a file: `createTlog` in
// @flight-deck/transports) in batches: when `flushBytes` are waiting, and at most `flushMs` after the first frame of a
// batch, so a crash or a power loss costs at most that much of the recording (and a file cut by one reads up to its last
// whole frame: see `TlogReader`). Writes to the sink are one at a time and in order. A sink that fails stops the
// recording: the error is kept (`error`), what was not written is counted (`lost`) and `close` throws it.
//
// What to record: put a `TlogTap` between a connection (or a router) and the stream it reads, and every whole frame that
// passes, in and (by default) out, is recorded; or `attach` the recorder to a running connection to record what it
// receives.
import type { MavLinkConnection, Received } from './connection'
import { MavLinkPacketSplitter, type SplitterOptions } from './splitter'
import type { ByteStream } from './stream'
import { TlogWriter } from './tlog'
import { carriesKey } from './signing'

/** Where a recording goes: its bytes, in order, and the end. */
export interface TlogSink {
  /** Takes the next bytes of the recording. What it throws stops the recording. */
  write(bytes: Uint8Array): Promise<void>
  /** The recording ended: nothing is written after this. */
  close(): Promise<void>
}

/** The options of a recorder. */
export interface TlogRecorderOptions {
  /** The longest a frame waits before it is written to the sink, in milliseconds (default `TLOG_FLUSH_MS`; at least 1). */
  flushMs?: number
  /** A batch this large (bytes) is written at once, whatever the time (default `TLOG_FLUSH_BYTES`; at least 1). */
  flushBytes?: number
  /** The time of a frame that is written without one: microseconds since 1970 (default: the clock, `Date.now()`). */
  clock?: () => number
}

/** How long a frame waits for the sink at most (ms): 1 s. */
export const TLOG_FLUSH_MS = 1000

/** The batch that is written at once (bytes): 16 KiB. */
export const TLOG_FLUSH_BYTES = 16_384

/**
 * The clock: microseconds since 1970.
 *
 * @returns now
 */
function nowUs(): number {
  return Date.now() * 1000
}

/** A recording being made. */
export class TlogRecorder {
  /** Where it goes. */
  readonly sink: TlogSink
  /** The longest a frame waits (ms). */
  readonly flushMs: number
  /** The batch written at once (bytes). */
  readonly flushBytes: number
  private readonly clock: () => number
  /** Frames taken by `write` (written, waiting or lost). */
  records = 0
  /** Bytes the sink has taken. */
  bytesWritten = 0
  /** In how many writes. */
  flushes = 0
  /** Frames that never reached the sink: it failed, or they came after `close`. */
  lost = 0
  /** What the sink threw: the recording stopped there. */
  error: Error | null = null
  private pending = new TlogWriter()
  private pendingRecords = 0
  private timer: ReturnType<typeof setTimeout> | undefined = undefined
  /** The write to the sink under way (`writing` is its number, 0 when none). */
  private current: Promise<void> | null = null
  private writing = 0
  private writes = 0
  private closed = false

  /**
   * A recorder.
   *
   * @param sink where the recording goes
   * @param options when it is written
   */
  constructor(sink: TlogSink, options: TlogRecorderOptions = {}) {
    const o = { flushMs: TLOG_FLUSH_MS, flushBytes: TLOG_FLUSH_BYTES, clock: nowUs, ...options }
    this.sink = sink
    this.flushMs = Math.max(1, o.flushMs)
    this.flushBytes = Math.max(1, o.flushBytes)
    this.clock = o.clock
  }

  /**
   * Whether `close` has been called.
   *
   * @returns whether `close` has been called
   */
  get isClosed(): boolean {
    return this.closed
  }

  /**
   * Bytes taken and not yet given to the sink.
   *
   * @returns the bytes waiting
   */
  get waiting(): number {
    return this.pending.size
  }

  /**
   * Records `frame` (a whole MAVLink 1 or 2 frame, as on the wire) at `timeUs` (microseconds since 1970; default now).
   * Never waits: the frame is written with its batch.
   *
   * @param frame the frame
   * @param timeUs when (µs since 1970)
   */
  write(frame: Uint8Array, timeUs: number | null = null): void {
    this.records += 1

    if (!this.accepting) {
      this.lost += 1

      return
    }
    this.pending.add(timeUs ?? this.clock(), frame)
    this.pendingRecords += 1
    this.schedule()
  }

  /**
   * Whether frames are still taken: not closed, and the sink has not failed.
   *
   * @returns true while recording
   */
  private get accepting(): boolean {
    return !this.closed && this.error === null
  }

  /** Writes the batch now when it is large enough, or starts its timer. */
  private schedule(): void {
    if (this.pending.size >= this.flushBytes) {
      void this.flush()

      return
    }
    this.timer ??= setTimeout(() => {
      this.timer = undefined
      void this.flush()
    }, this.flushMs)
  }

  /**
   * Writes what is waiting to the sink, after the writes already under way, and waits for it. Never throws: a sink that
   * fails sets `error`.
   */
  async flush(): Promise<void> {
    clearTimeout(this.timer)
    this.timer = undefined

    // Only waits when a write is under way: otherwise the batch is taken now, as in Pikoc, not a microtask later (when
    // frames written in the meantime would have joined it).
    if (this.current !== null && this.writing !== 0) {
      await this.writesDone()
    }
    await this.writeBatch()
  }

  /** Takes what is waiting and gives it to the sink (the batch is taken before the first `await`). */
  private async writeBatch(): Promise<void> {
    if (this.pendingRecords === 0) {
      return
    }
    const bytes = this.pending.bytes()
    const count = this.pendingRecords
    this.pending = new TlogWriter()
    this.pendingRecords = 0

    if (this.error !== null) {
      this.lost += count

      return
    }
    this.writes += 1
    const id = this.writes
    this.writing = id
    const work = this.put(bytes, count)
    this.current = work
    await work

    if (this.writing === id) {
      this.writing = 0
      this.current = null
    }
  }

  /** Waits until no write to the sink is under way. */
  private async writesDone(): Promise<void> {
    for (let running = this.current; running !== null && this.writing !== 0; running = this.current) {
      // eslint-disable-next-line no-await-in-loop -- one write after the other
      await running
    }
  }

  /**
   * Gives a batch to the sink; a failure is kept.
   *
   * @param bytes the batch
   * @param count the frames in it
   */
  private async put(bytes: Uint8Array, count: number): Promise<void> {
    try {
      await this.sink.write(bytes)
      this.bytesWritten += bytes.length
      this.flushes += 1
    } catch (error) {
      this.error = error instanceof Error ? error : new Error(String(error))
      this.lost += count
    }
  }

  /** Writes what is waiting and closes the sink (twice is fine). Throws what the sink threw, if it failed. */
  async close(): Promise<void> {
    if (!this.closed) {
      this.closed = true
      await this.flush()
      await this.closeSink()
    }
    if (this.error !== null) {
      throw this.error
    }
  }

  /** Closes the sink, keeping what it throws unless an error is already kept. */
  private async closeSink(): Promise<void> {
    try {
      await this.sink.close()
    } catch (error) {
      this.error ??= error instanceof Error ? error : new Error(String(error))
    }
  }

  /**
   * Records every frame `conn` receives from now on (while its `run()` runs, and only what its signing policy lets
   * through). What it sends is not seen here: put a `TlogTap` under the connection for that.
   *
   * @param conn the connection
   * @returns the function that stops it
   */
  attach(conn: MavLinkConnection): () => void {
    const id = conn.on((r: Received) => this.record(r.packet.buffer))

    return () => {
      conn.off(id)
    }
  }

  /**
   * Records a frame unless it carries a signing key (SETUP_SIGNING).
   *
   * @param frame the frame
   */
  record(frame: Uint8Array): void {
    if (!carriesKey(frame)) {
      this.write(frame)
    }
  }
}

/** The options of a tap. */
export interface TlogTapOptions {
  /** Record what is written to the stream too (default true). */
  sent?: boolean
  /**
   * CRC-extra by message id: the frames that are recorded (default: every generated dialect). A frame of a message that
   * is not here cannot be told from noise, and is not recorded.
   */
  magicNumbers?: Map<number, number>
}

/**
 * A byte stream that records the frames that pass through it: put it between a `MavLinkConnection` (or anything else)
 * and the stream (a link, a `MavLinkRouter`) it would use. Frames are found whole and checked against their CRC in each
 * direction on its own, so a frame split over several reads is recorded once, when it is whole. The bytes pass
 * unchanged. Closing the tap closes the stream, not the recorder. A SETUP_SIGNING frame, which carries a signing key, is
 * never recorded (nor by `attach`).
 */
export class TlogTap implements ByteStream {
  private readonly sent: boolean
  private readonly incoming: MavLinkPacketSplitter
  private readonly outgoing: MavLinkPacketSplitter

  /**
   * A tap.
   *
   * @param stream the stream it passes the bytes to and from
   * @param recorder what records the frames
   * @param options what is recorded
   */
  constructor(readonly stream: ByteStream, readonly recorder: TlogRecorder, options: TlogTapOptions = {}) {
    const { sent, ...splitter }: TlogTapOptions & SplitterOptions = options
    this.sent = sent ?? true
    this.incoming = new MavLinkPacketSplitter(splitter)
    this.outgoing = new MavLinkPacketSplitter(splitter)
  }

  /**
   * The next bytes of the stream, after recording the frames they complete.
   *
   * @returns the bytes, or null once the stream has ended
   */
  async read(): Promise<Uint8Array | null> {
    const chunk = await this.stream.read()
    if (chunk !== null) {
      this.recordAll(this.incoming, chunk)
    }

    return chunk
  }

  /**
   * Writes to the stream, and records the frames once they are written (a write that fails records nothing).
   *
   * @param bytes the bytes
   */
  async write(bytes: Uint8Array): Promise<void> {
    await this.stream.write(bytes)

    if (this.sent) {
      this.recordAll(this.outgoing, bytes)
    }
  }

  /**
   * Records the frames `bytes` complete in one direction.
   *
   * @param splitter the direction's splitter
   * @param bytes the bytes
   */
  private recordAll(splitter: MavLinkPacketSplitter, bytes: Uint8Array): void {
    for (const raw of splitter.push(bytes)) {
      this.recorder.record(raw.buffer)
    }
  }

  /** Closes the stream (not the recorder). */
  close(): void {
    this.stream.close()
  }
}
