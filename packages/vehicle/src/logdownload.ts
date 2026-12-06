// Downloading a big file (a flight log) over MAVLink FTP into a sink, in order, without holding it in memory, and going on
// from what an earlier try left in the sink.
//
// It uses the same burst reads as `readFile` (ftpread.ts), but a chunk is passed to the sink as soon as it and everything
// before it have arrived, and then let go: memory holds only the chunks that arrived ahead of a gap (a burst has at most
// a few thousand). The sink is written strictly in order, so what it holds at any moment is a prefix of the file; after
// a cancel, a failure or a lost link the caller starts again with `startAt` = the bytes the sink holds, and the download
// goes on from there.
//
// Checks: the size at the end is the one the caller expected (the listing's), and the CRC-32 the vehicle computes for the
// file (CalcFileCRC32) is the one computed over the bytes written. A vehicle that cannot compute it gives a download that
// is not `verified`: the caller must not take it for a log that is known to be whole (and must not erase the log on the
// vehicle).
//
// Never download while the vehicle is armed: that is the caller's rule (the vehicle's FTP and its logging compete for the
// card).
import { Crc32 } from '@flight-deck/mavlink'
import { type FtpClient, FtpError } from './ftp'
import { type BurstOptions, ReadState, burst, cancelled, fill } from './ftpread'

/** Where the bytes of a download go, in order. */
export interface FileSink {
  /**
   * Takes the next bytes of the file. What it throws (a full disk) ends the download as `FTP_SINK`.
   *
   * @param bytes the bytes
   * @returns when they are taken
   */
  write(bytes: Uint8Array): Promise<void>
}

/** A download, and how it went. */
export interface FileDownload {
  /** The size of the file now in the sink (bytes). */
  size: number
  /** Where this download began: the bytes the sink held before it. */
  resumedFrom: number
  /** The CRC-32 of the whole file (see `Crc32`). */
  crc: number
  /**
   * Whether the vehicle's own CRC-32 of the file was asked for and is `crc`. False when the vehicle could not give it
   * (see `crcError`): the file is whole by its size, and not checked.
   */
  verified: boolean
  /** Why the CRC could not be checked, or "". */
  crcError: string
  /** The size the vehicle gave on opening. */
  estimate: number
  /** How many bursts were requested. */
  bursts: number
  /** How many single reads filled gaps. */
  reads: number
  /** How many data packets arrived, duplicates included. */
  packets: number
  /** How long it took (ms). */
  elapsedMs: number
}

/**
 * The message of what was thrown.
 *
 * @param error what was thrown
 * @returns its message
 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Passes on what has arrived in order, and keeps the CRC of it. */
class Flusher {
  /**
   * A flusher.
   *
   * @param sink where the bytes go
   * @param crc the CRC of what the sink holds
   * @param pos how many bytes of the file the sink holds
   */
  constructor(readonly sink: FileSink, readonly crc: Crc32, public pos: number) {}

  /**
   * Writes every chunk that is next in order, and lets it go.
   *
   * @param s the read
   */
  async flush(s: ReadState): Promise<void> {
    let more = true
    while (more) {
      // eslint-disable-next-line no-await-in-loop -- one chunk after the other
      more = await this.flushOne(s)
    }
  }

  /**
   * Writes the chunk that is next in order, if it is there, and lets it go.
   *
   * @param s the read
   * @returns whether the next one may be there too
   */
  private async flushOne(s: ReadState): Promise<boolean> {
    const key = this.pos - (this.pos % s.size)
    const chunk = s.chunks.get(key)
    if (chunk === undefined) {
      return false
    }
    // The first chunk of a download that goes on may begin before what the sink holds.
    const skip = this.pos - key
    if (skip > chunk.length) {
      throw new FtpError('FTP_PROTOCOL', `the chunk at ${key} has ${chunk.length} bytes, and ${skip} of it are already held`)
    }
    await this.pass(chunk.subarray(skip))
    s.chunks.delete(key)

    return chunk.length >= s.size
  }

  /**
   * Writes bytes to the sink and into the CRC.
   *
   * @param part the bytes
   */
  private async pass(part: Uint8Array): Promise<void> {
    if (part.length === 0) {
      return
    }
    try {
      await this.sink.write(part)
    } catch (error) {
      throw new FtpError('FTP_SINK', `writing the file: ${messageOf(error)}`)
    }
    this.crc.update(part)
    this.pos += part.length
  }
}

/** How many bursts were requested, and how many single reads filled gaps. */
interface Counts {
  bursts: number
  reads: number
}

/** What the rounds of a download need besides the client and the read. */
interface Round {
  flusher: Flusher
  burst: BurstOptions
  maxAhead: number
  counts: Counts
}

/**
 * Throws what went wrong in the read, if anything.
 *
 * @param s the read
 */
function throwFailure(s: ReadState): void {
  if (s.failure !== null) {
    throw s.failure
  }
}

/**
 * Checks a read after a burst: a failure, a cancel, the time run out.
 *
 * @param client the client
 * @param s the read
 */
function checkBurst(client: FtpClient, s: ReadState): void {
  throwFailure(s)

  if (client.aborted()) {
    throw cancelled()
  }
  if (s.late() && !s.complete()) {
    throw new FtpError('FTP_TIMEOUT', `the file is not whole after the time given for it (${s.bytes} bytes so far)`)
  }
}

/**
 * Reads up to 4 missing chunks one by one (more than that are left to the next burst).
 *
 * @param client the client
 * @param s the read
 * @param counts the counts
 */
async function fillHoles(client: FtpClient, s: ReadState, counts: Counts): Promise<void> {
  const holes = s.holes(4)
  if (s.complete() || ![1, 2, 3, 4].includes(holes.length)) {
    return
  }
  for (const at of holes) {
    counts.reads += 1
    // eslint-disable-next-line no-await-in-loop -- one read after the other
    await fill(client, s, at)
  }
  throwFailure(s)
}

/**
 * One round: a burst at the front, the gaps filled, and what is in order passed on.
 *
 * @param client the client
 * @param s the read
 * @param d the round's needs
 */
async function round(client: FtpClient, s: ReadState, d: Round): Promise<void> {
  if (client.aborted()) {
    throw cancelled()
  }
  d.counts.bursts += 1
  await burst(client, s, s.front, d.burst)
  checkBurst(client, s)
  await fillHoles(client, s, d.counts)
  await d.flusher.flush(s)
}

/**
 * Checks that a download moves: progress is the FRONT moving (the file in order), not chunks arriving ahead of a gap
 * that never closes; and what is held ahead of the front is bounded (a piece that never arrives must not make the rest
 * pile up in memory).
 *
 * @param client the client
 * @param s the read
 * @param stalls how many rounds in a row did not move the front
 * @param maxAhead the most bytes held ahead of the front
 */
function checkProgress(client: FtpClient, s: ReadState, stalls: number, maxAhead: number): void {
  if (stalls > client.retries) {
    throw new FtpError('FTP_TIMEOUT', `no progress reading the file at ${s.front} after ${stalls} bursts`)
  }
  if (s.chunks.size * s.size > maxAhead) {
    const held = s.chunks.size * s.size
    throw new FtpError('FTP_TIMEOUT', `the chunk at ${s.front} does not arrive, and ${held} bytes are held beyond it`)
  }
}

/**
 * Rounds of bursts and gap-filling, passing the data on after each, until the file is whole.
 *
 * @param client the client
 * @param s the read
 * @param d the round's needs
 */
async function rounds(client: FtpClient, s: ReadState, d: Round): Promise<void> {
  let stalls = 0
  while (!s.complete()) {
    const before = s.front
    // eslint-disable-next-line no-await-in-loop -- one round after the other
    await round(client, s, d)
    stalls = s.front === before ? stalls + 1 : 0
    checkProgress(client, s, stalls, d.maxAhead)
  }
  await d.flusher.flush(s)
}

/**
 * A download that is cancelled or runs out of time keeps what has arrived in order: it goes to the sink, so that the
 * next try goes on from there. (After any other failure the chunks are not trusted, and the sink keeps what it has.)
 *
 * @param f the flusher
 * @param s the read
 * @param e what ended the download
 */
async function keepWhatArrived(f: Flusher, s: ReadState, e: unknown): Promise<void> {
  if (!(e instanceof FtpError) || !['FTP_ABORTED', 'FTP_TIMEOUT'].includes(e.code)) {
    return
  }
  try {
    await f.flush(s)
  } catch {
    // the sink keeps what it has
  }
}

/** How `downloadFile` downloads. */
export interface DownloadOptions {
  /** The bytes the sink holds already (default 0, a new file). */
  startAt?: number
  /** The CRC-32 (see `Crc32`) of those first `startAt` bytes: the caller computes it from what it holds (default 0). */
  crcAtStart?: number
  /** The size the file should have (the listing's), or -1 for no check (the default). */
  expectedSize?: number
  /** Told how many bytes of the file have arrived, and the size the vehicle gave on opening (default: nothing). */
  progress?: (bytes: number, estimate: number) => void
  /** How long a burst may be silent before it counts as over (default 250 ms). */
  silenceMs?: number
  /** The most the whole download may take (default 0: none, so that a big log has the time it needs). */
  deadlineMs?: number
  /** The most the file may hold (default 2 GB; offsets in FTP are 32 bits). */
  maxBytes?: number
  /** Whether to ask the vehicle for its CRC at the end (default true). */
  checkCrc?: boolean
  /** How long to wait for the CRC (default 30 s): the vehicle reads the whole file to compute it, asked once. */
  crcWaitMs?: number
  /** The most bytes held ahead of a piece that does not arrive (default 16 MB). */
  maxAheadBytes?: number
}

const DOWNLOAD_DEFAULTS: Required<DownloadOptions> = {
  startAt: 0,
  crcAtStart: 0,
  expectedSize: -1,
  progress: () => undefined,
  silenceMs: 250,
  deadlineMs: 0,
  maxBytes: 2_000_000_000,
  checkCrc: true,
  crcWaitMs: 30_000,
  maxAheadBytes: 16_777_216,
}

/**
 * The read of a download: from the chunk that holds `startAt`; a file that is longer than the size expected is refused
 * as the data arrives, not after it was all written.
 *
 * @param client the client
 * @param o the options
 * @param started when the download started (ms since 1970)
 * @returns the read
 */
function stateOf(client: FtpClient, o: Required<DownloadOptions>, started: number): ReadState {
  const start = o.startAt - (o.startAt % client.readSize)
  const s = new ReadState(client.readSize, client.session, client.target, { max: o.maxBytes, start })
  if (o.expectedSize >= 0 && o.expectedSize < o.maxBytes) {
    s.max = o.expectedSize
    s.maxCode = 'FTP_SIZE'
  }
  s.deadline = o.deadlineMs > 0 ? started + o.deadlineMs : 0

  return s
}

/**
 * Checks the size of the file at the end.
 *
 * @param path the file, for the message
 * @param s the read
 * @param o the options
 */
function checkSize(path: string, s: ReadState, o: Required<DownloadOptions>): void {
  if (s.end < o.startAt) {
    throw new FtpError('FTP_PROTOCOL', `${path} has ${s.end} bytes, and the sink holds ${o.startAt} of it`)
  }
  if (o.expectedSize >= 0 && s.end !== o.expectedSize) {
    throw new FtpError('FTP_SIZE', `${path} has ${s.end} bytes, not the ${o.expectedSize} that were expected`)
  }
}

/**
 * The vehicle's CRC of the file, or the error that says why it can't be had (a cancel is thrown).
 *
 * @param client the client
 * @param path the file
 * @param waitMs how long to wait for it
 * @returns the CRC, or the error
 */
async function vehicleCrc(client: FtpClient, path: string, waitMs: number): Promise<number | FtpError> {
  try {
    return await client.calcCrc32(path, waitMs)
  } catch (error) {
    if (!(error instanceof FtpError) || error.code === 'FTP_ABORTED') {
      throw error
    }

    return error
  }
}

/**
 * Checks the file against the vehicle's CRC: an `FTP_CRC` FtpError when it differs.
 *
 * @param client the client
 * @param path the file
 * @param f the flusher, with the CRC of the bytes written
 * @param o the options
 * @returns whether it was checked, and why not
 */
async function verify(
  client: FtpClient,
  path: string,
  f: Flusher,
  o: Required<DownloadOptions>,
): Promise<{ verified: boolean, crcError: string }> {
  if (!o.checkCrc) {
    return { verified: false, crcError: 'not asked for' }
  }
  const theirs = await vehicleCrc(client, path, o.crcWaitMs)
  if (theirs instanceof FtpError) {
    return { verified: false, crcError: `${theirs.code}: ${theirs.message}` }
  }
  if (theirs !== f.crc.crc) {
    throw new FtpError('FTP_CRC', `${path}: the vehicle's CRC is ${theirs}, the bytes written have ${f.crc.crc}`)
  }

  return { verified: true, crcError: '' }
}

/**
 * Resets, opens and reads the file into the sink; on a failure keeps what arrived in order and terminates the session.
 *
 * @param client the client
 * @param path the file
 * @param s the read
 * @param d the round's needs
 * @returns the size the vehicle gave on opening
 */
async function transfer(client: FtpClient, path: string, s: ReadState, d: Round): Promise<number> {
  try {
    await client.reset()
    const estimate = await client.open(path)
    d.burst.estimate = estimate
    await rounds(client, s, d)

    return estimate
  } catch (error) {
    await keepWhatArrived(d.flusher, s, error)
    await client.terminate()

    if (error instanceof FtpError) {
      throw error
    }
    throw new FtpError('FTP_PROTOCOL', `downloading ${path}: ${messageOf(error)}`)
  }
}

/**
 * Downloads `path` into `sink`, in order, from the byte `startAt` on (the bytes the sink holds already, 0 for a new
 * file).
 * - `crcAtStart` is the CRC-32 (see `Crc32`) of those first `startAt` bytes: the caller computes it from what it holds;
 * - `expectedSize` is the size the file should have (the listing's), or -1 for no check: a file of another size ends the
 * download as `FTP_SIZE`, the bytes already written stay in the sink and are not to be trusted as that log;
 * - `progress(bytes, estimate)` is told how many bytes of the file have arrived, `estimate` being the size the vehicle
 * gave on opening;
 * - `silenceMs`, `retries` of the client and `deadlineMs` bound a vehicle that goes quiet or does not stop. The deadline
 * is for the whole download: 0 (the default) is none, so that a big log has the time it needs (`readFile` has 120 s);
 * - `maxBytes` bounds the file (default 2 GB; offsets in FTP are 32 bits), `checkCrc` asks the vehicle for its CRC at the
 * end (waiting `crcWaitMs` for it, as it reads the whole file to compute it, asked once);
 * - progress is the file coming in ORDER: a link that sends pieces ahead of one that never arrives stops the download
 * after `retries + 1` bursts, and what is held ahead of that piece is bounded by `maxAheadBytes` (16 MB), both as
 * `FTP_TIMEOUT`;
 * - `expectedSize` also bounds the data: a file longer than expected is refused as it arrives (`FTP_SIZE`), never written
 * to the sink past it.
 *
 * The bytes of the first chunk that the sink holds already (a resume does not start at a chunk border) are skipped, NOT
 * compared with what the sink holds: a file that changed on the vehicle since the earlier try is caught by the CRC at the
 * end, after the rest was downloaded. Callers that can read the sink back may compare those bytes themselves before they
 * go on. Failures: `FTP_ABORTED` (the client's signal; the sink holds a prefix, and `startAt` can go on from it),
 * `FTP_TIMEOUT`, `FTP_PROTOCOL` (a vehicle that contradicts itself, or a file shorter than what is held), `FTP_SIZE`,
 * `FTP_CRC` (the vehicle's CRC is not the one of the bytes written: the file is bad, start it again from 0), `FTP_SINK`
 * (the sink failed), `FTP_CALLBACK`, and whatever a Nack says (`FTP_NOT_FOUND` ...). The session is terminated whatever
 * ends the download.
 *
 * @param client the client
 * @param path the file
 * @param sink where the bytes go
 * @param options how to download
 * @returns the download
 */
export async function downloadFile(
  client: FtpClient,
  path: string,
  sink: FileSink,
  options: DownloadOptions = {},
): Promise<FileDownload> {
  const o = { ...DOWNLOAD_DEFAULTS, ...options }
  const started = Date.now()
  if (o.startAt < 0) {
    throw new FtpError('FTP_PROTOCOL', `a download cannot start at ${o.startAt}`)
  }
  const s = stateOf(client, o, started)
  const flusher = new Flusher(sink, new Crc32(o.crcAtStart), o.startAt)
  const start = s.front
  const progress = (bytes: number, est: number): void => o.progress(start + bytes, est)
  const counts = { bursts: 0, reads: 0 }
  const d: Round = { flusher, burst: { silenceMs: o.silenceMs, progress, estimate: 0 }, maxAhead: o.maxAheadBytes, counts }
  const estimate = await transfer(client, path, s, d)
  await client.terminate()
  checkSize(path, s, o)
  const { verified, crcError } = await verify(client, path, flusher, o)
  const elapsedMs = Date.now() - started

  const { crc } = flusher.crc

  return { size: s.end, resumedFrom: o.startAt, crc, verified, crcError, estimate, ...counts, packets: s.packets, elapsedMs }
}
