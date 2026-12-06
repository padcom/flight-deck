// Reading a whole file over MAVLink FTP with burst reads, filling the gaps a lossy link leaves.
//
// One BurstReadFile makes the vehicle send the file as a stream of Acks, with no request for each: that is what makes a
// 1 MB-class file (the packed parameter file of a big vehicle) take seconds. Packets of a burst get lost, and the stream
// has no retransmission, so every chunk is kept under its offset and what is missing is asked for after the burst:
//   - the burst ends with `burst_complete` (its last packet, or the end of the file), or with silence (`silenceMs`);
//   - up to 4 missing chunks are read one by one (ReadFile, which is asked again after a timeout); more than that, or a
//     file whose end has not arrived, start a new burst at the first missing chunk;
//   - the end of the file is a Nack EndOfFile (or a chunk shorter than a read) and counts only when no chunk is missing
//     before it.
// Every request asks for the same read size (the client's), as a file that is made up as it is read (the packed
// parameter file) answers one other size with an error. The session is terminated on every exit, a cancel included.
import { FileTransferProtocol, byteAt, delay, type Received } from '@flight-deck/mavlink'
import { type FtpClient, FtpError, FtpNack, FtpOpcode, FtpPacket, errorOfNack, ftpMessage, ftpPacketOf } from './ftp'
import { type Target, from } from './operations'

/**
 * The most a file may hold (16 MB: the packed parameter file of the biggest vehicle is under 1 MB).
 */
export const MAX_FILE_BYTES = 16_777_216

/** How long a whole read may take (ms), unless told otherwise. */
export const DEFAULT_DEADLINE_MS = 120_000

/** The least a file's bound is, whatever size the vehicle gave (bytes). */
const MIN_BOUND_BYTES = 262_144

/** The most data packets one burst may bring (a burst has 2000). */
const MAX_BURST_PACKETS = 4000

/** A file as read, and how it went. */
export interface FtpFileResult {
  /** The file. */
  data: Uint8Array
  /** The size the vehicle gave when the file was opened (an estimate for a file it makes up as it goes). */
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

/** Where a read begins and how much it may hold. */
export interface ReadLimits {
  /** The most a file may hold (bytes; default `MAX_FILE_BYTES`). */
  max?: number
  /**
   * Where the read begins (a multiple of the read size; default 0): a file that is read from the middle, to go on with a
   * download. What is before it is not wanted, and not kept if it arrives.
   */
  start?: number
}

/**
 * The packet in a message, or null when it isn't one.
 *
 * @param m the message
 * @returns the packet
 */
function parsed(m: FileTransferProtocol): FtpPacket | null {
  try {
    return ftpPacketOf(m)
  } catch {
    return null
  }
}

/** What has arrived of the file: its chunks by offset, where it ends, and what went wrong. */
export class ReadState {
  /** The chunks by offset. */
  readonly chunks = new Map<number, Uint8Array>()
  /** Where the file ends (from a Nack EndOfFile or a short chunk); -1 until known. */
  end = -1
  /** The offset of the first chunk that has not arrived. */
  front: number
  /** The end of the farthest chunk that arrived. */
  top: number
  /** The bytes held. */
  bytes = 0
  /** The data packets that arrived. */
  packets = 0
  /**
   * When a packet last brought something new (a chunk not held yet, or where the file ends): a burst is silent when
   * nothing has for a while, however many packets repeat what is known.
   */
  lastNew = 0
  /** How many data packets this burst has had. */
  burstPackets = 0
  /** Whether the vehicle said the burst is complete. */
  burstDone = false
  /** What went wrong, if anything. */
  failure: FtpError | null = null
  /** The most a file may hold (bytes): a vehicle that goes on past it is refused, not stored. */
  max: number
  /**
   * The error code for a file that goes past `max` (`FTP_PROTOCOL`; a download that knows the size to expect says
   * `FTP_SIZE`).
   */
  maxCode = 'FTP_PROTOCOL'
  /** When the read has taken too long (ms since 1970; 0: no limit). */
  deadline = 0

  /**
   * A read.
   *
   * @param size the read size
   * @param session the session
   * @param target the vehicle
   * @param limits where the read begins and how much it may hold
   */
  constructor(readonly size: number, readonly session: number, readonly target: Target, limits: ReadLimits = {}) {
    const l = { max: MAX_FILE_BYTES, start: 0, ...limits }
    this.max = l.max
    this.front = l.start
    this.top = l.start
  }

  /**
   * Whether the read has run out of time.
   *
   * @returns true when it has
   */
  late(): boolean {
    return this.deadline > 0 && Date.now() >= this.deadline
  }

  /**
   * Whether the whole file is there.
   *
   * @returns true when it is
   */
  complete(): boolean {
    return this.end >= 0 && this.front >= this.end
  }

  /**
   * Notes the first failure.
   *
   * @param code its code
   * @param message what happened
   */
  fail(code: string, message: string): void {
    this.failure ??= new FtpError(code, message)
  }

  /**
   * Notes where the file ends. Two different ends, or data beyond the end, are a vehicle that contradicts itself.
   *
   * @param at the end
   */
  setEnd(at: number): void {
    const problem = this.endProblem(at)
    if (problem !== null) {
      this.fail(...problem)

      return
    }
    if (this.end < 0) {
      this.lastNew = Date.now()
    }
    this.end = at
  }

  /**
   * What is wrong with an end at `at`.
   *
   * @param at the end
   * @returns the code and message, or null
   */
  private endProblem(at: number): [string, string] | null {
    if (this.endKnownElsewhere(at)) {
      return ['FTP_PROTOCOL', `the file ends at ${this.end} and at ${at}`]
    }
    if (this.top > at) {
      return ['FTP_PROTOCOL', `the file ends at ${at}, and there is data up to ${this.top}`]
    }

    return this.overMax(`the file ends at ${at}`, at)
  }

  /**
   * Whether the end is known, and is not `at`.
   *
   * @param at an end
   * @returns true when it is elsewhere
   */
  private endKnownElsewhere(at: number): boolean {
    return this.end >= 0 && this.end !== at
  }

  /**
   * Whether data up to `at` is past the end of the file.
   *
   * @param at where the data ends
   * @returns true when it is
   */
  private pastEnd(at: number): boolean {
    return this.end >= 0 && at > this.end
  }

  /**
   * The problem of a file that reaches `at`, past the most it may hold.
   *
   * @param what what reaches there, for the message
   * @param at where it reaches
   * @returns the code and message, or null when it is within
   */
  private overMax(what: string, at: number): [string, string] | null {
    return at > this.max ? [this.maxCode, `${what}: more than the ${this.max} bytes a file may hold`] : null
  }

  /**
   * Whether a chunk is held already, or brings nothing.
   *
   * @param offset where
   * @param data the bytes
   * @returns true for a repeat
   */
  private isRepeat(offset: number, data: Uint8Array): boolean {
    return data.length === 0 || offset < this.front || this.chunks.has(offset)
  }

  /**
   * Keeps the chunk at `offset`. Chunks are all at multiples of the read size, and only the last is shorter.
   *
   * @param offset where
   * @param data the bytes
   */
  accept(offset: number, data: Uint8Array): void {
    this.packets += 1

    // A chunk before the front is one that is held (or, in a download, was passed on and let go): a repeat.
    if (this.isRepeat(offset, data)) {
      return
    }
    const problem = this.chunkProblem(offset, data.length)
    if (problem !== null) {
      this.fail(...problem)

      return
    }
    this.keep(offset, data)
  }

  /**
   * What is wrong with a chunk.
   *
   * @param offset where
   * @param n its length
   * @returns the code and message, or null
   */
  private chunkProblem(offset: number, n: number): [string, string] | null {
    if (offset % this.size !== 0) {
      return ['FTP_PROTOCOL', `data at ${offset}: not at a multiple of the read size ${this.size}`]
    }
    if (this.pastEnd(offset + n)) {
      return ['FTP_PROTOCOL', `data up to ${offset + n}, past the end of the file at ${this.end}`]
    }

    return this.overMax(`data up to ${offset + n}`, offset + n)
  }

  /**
   * Stores a chunk that is new and fits.
   *
   * @param offset where
   * @param data the bytes
   */
  private keep(offset: number, data: Uint8Array): void {
    this.chunks.set(offset, data)
    this.lastNew = Date.now()
    this.bytes += data.length
    this.top = Math.max(this.top, offset + data.length)

    if (data.length < this.size) {
      this.setEnd(offset + data.length)
    }
    while (this.chunks.has(this.front)) {
      this.front += this.size
    }
  }

  /**
   * Where the file is known to reach.
   *
   * @returns its end, or the end of the farthest chunk
   */
  private reach(): number {
    return this.end >= 0 ? this.end : this.top
  }

  /**
   * The offsets of the chunks missing below where the file is known to reach, the first `limit + 1` of them.
   *
   * @param limit how many are wanted
   * @returns the offsets
   */
  holes(limit: number): number[] {
    const found: number[] = []
    const high = this.reach()
    for (let at = this.front; at < high && found.length <= limit; at += this.size) {
      if (!this.chunks.has(at)) {
        found.push(at)
      }
    }

    return found
  }

  /**
   * A packet of a burst (a reply to BurstReadFile on this session, from the vehicle).
   *
   * @param r a message
   */
  take(r: Received): void {
    const p = this.packetOf(r)
    if (p === null) {
      return
    }
    this.takePacket(p)

    if (p.burstComplete) {
      this.burstDone = true
    }
  }

  /**
   * The data of an Ack, or what a Nack says.
   *
   * @param p the packet
   */
  private takePacket(p: FtpPacket): void {
    if (p.opcode === FtpOpcode.ACK) {
      this.burstPackets += 1
      this.accept(p.offset, p.data)
    } else if (p.opcode === FtpOpcode.NACK) {
      this.takeNack(p)
    }
  }

  /**
   * The packet in a message, when it is a reply of the vehicle to a burst on this session.
   *
   * @param r a message
   * @returns the packet, or null
   */
  private packetOf(r: Received): FtpPacket | null {
    const m = r.message
    if (!(m instanceof FileTransferProtocol) || !from(r, this.target)) {
      return null
    }
    const p = parsed(m)

    return this.isBurstReply(p) ? p : null
  }

  /**
   * Whether a packet is a reply to a burst on this session.
   *
   * @param p the packet
   * @returns true when it is
   */
  private isBurstReply(p: FtpPacket | null): p is FtpPacket {
    return p !== null && p.session === this.session && p.reqOpcode === FtpOpcode.BURST_READ_FILE
  }

  /**
   * A Nack of a burst: the end of the file, or a failure.
   *
   * @param p the Nack
   */
  private takeNack(p: FtpPacket): void {
    if (byteAt(p.data, 0) === FtpNack.EOF) {
      this.setEnd(p.offset)
    } else {
      this.failure = errorOfNack(`reading a burst at ${p.offset}`, p)
    }
  }

  /**
   * The file, from its chunks (all there: `complete()`).
   *
   * @returns the file
   */
  assemble(): Uint8Array {
    const out = new Uint8Array(this.end)
    for (let at = 0; at < this.end; at += this.size) {
      out.set(this.chunks.get(at)!, at)
    }

    return out
  }
}

/**
 * The error of a cancelled read.
 *
 * @returns the error
 */
export function cancelled(): FtpError {
  return new FtpError('FTP_ABORTED', 'reading the file: cancelled')
}

/** How a burst is waited for and reported. */
export interface BurstOptions {
  /** How long a burst may be silent before it counts as over (ms). */
  silenceMs: number
  /** Told the bytes that have arrived and the size the vehicle gave. */
  progress: (bytes: number, estimate: number) => void
  /** The size the vehicle gave on opening. */
  estimate: number
}

/**
 * Reports the progress. What the caller's callback throws is no reason to leave the file open: it ends the read as an
 * error.
 *
 * @param s the read
 * @param o the callback and the estimate
 */
function report(s: ReadState, o: BurstOptions): void {
  try {
    o.progress(s.bytes, o.estimate)
  } catch (error) {
    s.fail('FTP_CALLBACK', `the progress callback failed: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/**
 * Whether a burst has room and time left, and the file is not whole.
 *
 * @param s the read
 * @returns true while it has
 */
function burstOpen(s: ReadState): boolean {
  return !s.complete() && s.burstPackets <= MAX_BURST_PACKETS && !s.late()
}

/**
 * Whether a burst is still on: neither the vehicle nor the read says it is over, and it has had no more packets than a
 * burst can have (2000, twice over).
 *
 * @param client the client
 * @param s the read
 * @returns true while it is
 */
function burstGoesOn(client: FtpClient, s: ReadState): boolean {
  return !client.aborted() && s.failure === null && !s.burstDone && burstOpen(s)
}

/**
 * Waits for a burst to end, reporting new data as it comes. Over when the vehicle says so, when nothing NEW has come
 * for `silenceMs` (a vehicle that repeats what it sent is as silent as one that says nothing), or after more packets
 * than a burst can have.
 *
 * @param client the client
 * @param s the read
 * @param o how to wait and report
 */
async function waitForBurst(client: FtpClient, s: ReadState, o: BurstOptions): Promise<void> {
  let reported = s.bytes
  while (burstGoesOn(client, s) && Date.now() - s.lastNew < o.silenceMs) {
    // eslint-disable-next-line no-await-in-loop -- one look after the other
    await delay(2)

    if (s.bytes !== reported) {
      reported = s.bytes
      report(s, o)
    }
  }
}

/**
 * Sends a BurstReadFile.
 *
 * @param client the client
 * @param p the request
 */
async function sendBurst(client: FtpClient, p: FtpPacket): Promise<void> {
  try {
    await client.conn.send(ftpMessage(client.target, p))
  } catch (error) {
    if (error instanceof FtpError) {
      throw error
    }
    throw new FtpError('FTP_PROTOCOL', `a burst read: could not send (${error instanceof Error ? error.message : String(error)})`)
  }
}

/**
 * Asks for a burst at `start` and waits for it to end: `burst_complete`, the whole file there, silence of `silenceMs`,
 * a failure or a cancel.
 *
 * @param client the client
 * @param s the read
 * @param start where the burst begins
 * @param o how to wait and report
 */
export async function burst(client: FtpClient, s: ReadState, start: number, o: BurstOptions): Promise<void> {
  const p = new FtpPacket()
  p.seq = client.nextSeq()
  p.session = s.session
  p.opcode = FtpOpcode.BURST_READ_FILE
  p.size = s.size
  p.offset = start
  s.burstDone = false
  s.burstPackets = 0
  s.lastNew = Date.now()
  const id = client.conn.on(r => s.take(r))
  try {
    await sendBurst(client, p)
    await waitForBurst(client, s, o)
  } finally {
    client.conn.off(id)
  }
  report(s, o)
}

/**
 * One ReadFile of the chunk at `at`.
 *
 * @param client the client
 * @param s the read
 * @param at where
 */
async function fillOnce(client: FtpClient, s: ReadState, at: number): Promise<void> {
  const r = await client.call(FtpOpcode.READ_FILE, s.session, at, { size: s.size })
  if (r.opcode === FtpOpcode.NACK) {
    const e = errorOfNack(`reading at ${at}`, r)
    if (e.code !== 'FTP_EOF') {
      throw e
    }
    // The end of the file where a chunk is still missing: the file is shorter than the burst said.
    s.fail('FTP_PROTOCOL', `end of file at ${at}, where data had arrived beyond`)
  } else if (r.offset === at) {
    s.accept(at, r.data)
  }
}

/**
 * Reads the chunk at `at` with a ReadFile. A vehicle that does not answer is no failure here: the caller counts it as a
 * round that brought nothing.
 *
 * @param client the client
 * @param s the read
 * @param at where
 */
export async function fill(client: FtpClient, s: ReadState, at: number): Promise<void> {
  try {
    await fillOnce(client, s, at)
  } catch (error) {
    if (!(error instanceof FtpError) || error.code !== 'FTP_TIMEOUT') {
      throw error
    }
  }
}

/** How many bursts were requested, and how many single reads filled gaps. */
interface Counts {
  bursts: number
  reads: number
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
 * One round: a burst at the front, and the gaps filled.
 *
 * @param client the client
 * @param s the read
 * @param o how to wait and report
 * @param counts the counts
 */
async function round(client: FtpClient, s: ReadState, o: BurstOptions, counts: Counts): Promise<void> {
  if (client.aborted()) {
    throw cancelled()
  }
  counts.bursts += 1
  await burst(client, s, s.front, o)
  checkBurst(client, s)
  await fillHoles(client, s, counts)
}

/**
 * Rounds until the file is whole, or no round brings anything new `retries + 1` times in a row.
 *
 * @param client the client
 * @param s the read
 * @param o how to wait and report
 * @param counts the counts
 */
async function readRounds(client: FtpClient, s: ReadState, o: BurstOptions, counts: Counts): Promise<void> {
  let stalls = 0
  while (!s.complete()) {
    const before = s.bytes
    // eslint-disable-next-line no-await-in-loop -- one round after the other
    await round(client, s, o, counts)
    stalls = s.bytes === before ? stalls + 1 : 0

    if (stalls > client.retries) {
      throw new FtpError('FTP_TIMEOUT', `no progress reading the file at ${s.front} after ${stalls} bursts`)
    }
  }
}

/**
 * The most a file may hold, given what the vehicle said its size is: `factor` times that (at least 256 kB), and never
 * over `max`. Factor 0 means the vehicle's size says nothing (any file may be bigger): `max`.
 *
 * @param max the most any file may hold
 * @param estimate the size the vehicle gave
 * @param factor how many times that the file may be
 * @returns the bound
 */
function boundOf(max: number, estimate: number, factor: number): number {
  if (factor <= 0) {
    return max
  }

  return Math.min(Math.max(estimate * factor, MIN_BOUND_BYTES), max)
}

/** How `readFile` reads. */
export interface ReadFileOptions {
  /** Called as data arrives with the bytes so far and the size the vehicle gave on opening (default: nothing). */
  progress?: (bytes: number, estimate: number) => void
  /** How long a burst may be silent before it counts as over (default 250 ms). */
  silenceMs?: number
  /** The most the file may hold (default `MAX_FILE_BYTES`). */
  maxBytes?: number
  /** The most the whole read may take (default `DEFAULT_DEADLINE_MS`; 0: no limit). */
  deadlineMs?: number
  /** With a value over 0: the file may hold at most that many times the size the vehicle gave (default 0). */
  estimateFactor?: number
}

/**
 * Runs `work`, then terminates the client's session, also after an error or a cancel; an error that is not an FtpError
 * is an `FTP_PROTOCOL` one.
 *
 * @param client the client
 * @param what what is done, for the message
 * @param work the work
 * @returns what it gives
 */
async function terminating<T>(client: FtpClient, what: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    if (error instanceof FtpError) {
      throw error
    }
    throw new FtpError('FTP_PROTOCOL', `${what}: ${error instanceof Error ? error.message : String(error)}`)
  } finally {
    await client.terminate()
  }
}

/**
 * Reads the whole of `path`: resets the sessions, opens the file, bursts it and fills the gaps, terminates the session
 * (also after an error or a cancel). `progress(bytes, estimate)` is called as data arrives, `estimate` being the size
 * the vehicle gave on opening. `silenceMs` is how long a burst may be silent before it counts as over. Failures:
 * `FTP_ABORTED` (the client's signal), `FTP_TIMEOUT` (no new data for `retries + 1` bursts), `FTP_PROTOCOL` (a vehicle
 * that contradicts itself, or goes on past `maxBytes`), `FTP_CALLBACK` (the progress callback threw), and whatever a
 * Nack of the vehicle says (`FTP_NOT_FOUND`, `FTP_ERRNO` ...). The session is terminated whatever ends the read.
 *
 * Two more bounds on a vehicle that does not stop: `deadlineMs` is the most the whole read may take (default 120 s; 0:
 * no limit), after which it fails with `FTP_TIMEOUT`; and with `estimateFactor` over 0 the most the file may hold is that
 * many times the size the vehicle gave on opening (but at least 256 kB, and never over `maxBytes`), so a file that grows
 * without end is refused when it is clearly bigger than it said, not at the 16 MB of `maxBytes`.
 *
 * @param client the client
 * @param path the file
 * @param options how to read
 * @returns the file and how it went
 */
export async function readFile(client: FtpClient, path: string, options: ReadFileOptions = {}): Promise<FtpFileResult> {
  const o = {
    progress: (): void => undefined, silenceMs: 250, maxBytes: MAX_FILE_BYTES, deadlineMs: DEFAULT_DEADLINE_MS, estimateFactor: 0,
    ...options,
  }
  const started = Date.now()
  const s = new ReadState(client.readSize, client.session, client.target, { max: o.maxBytes })
  s.deadline = o.deadlineMs > 0 ? started + o.deadlineMs : 0
  const counts: Counts = { bursts: 0, reads: 0 }
  const estimate = await terminating(client, `reading ${path}`, async () => {
    await client.reset()
    const est = await client.open(path)
    s.max = boundOf(o.maxBytes, est, o.estimateFactor)
    await readRounds(client, s, { silenceMs: o.silenceMs, progress: o.progress, estimate: est }, counts)

    return est
  })

  return { data: s.assemble(), estimate, ...counts, packets: s.packets, elapsedMs: Date.now() - started }
}
