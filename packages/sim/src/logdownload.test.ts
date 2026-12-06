// Downloading a log over FTP into a sink: in order, from where an earlier try left off, with the size and the vehicle's
// CRC checked.
import { Crc32, MavLinkConnection, MemoryStream, crc32Of } from '@flight-deck/mavlink'
import {
  FtpClient, FtpError, downloadFile, type DownloadOptions, type FileDownload, type FileSink, type FtpOptions, type Target,
} from '@flight-deck/vehicle'
import { expect, it } from 'vitest'
import { SimulatedAutopilot } from './simulator'

const VEHICLE: Target = { system: 1, component: 1 }
const FAST: FtpOptions = { timeoutMs: 150, retries: 3, session: 7 }
const LOG = '/APM/LOGS/00000001.BIN'

/** A ground station and a simulated vehicle, both running. */
interface Rig {
  /** The ground station's connection. */
  gcs: MavLinkConnection
  /** The vehicle. */
  sim: SimulatedAutopilot
}

/**
 * A ground station and a vehicle on the two ends of a pipe, both running.
 *
 * @returns the two
 */
function rig(): Rig {
  const [gcsEnd, simEnd] = MemoryStream.pair()
  const gcs = new MavLinkConnection(gcsEnd)
  const sim = new SimulatedAutopilot(simEnd)
  void gcs.run()
  void sim.conn.run()

  return { gcs, sim }
}

/** A sink in memory: the bytes in the order they were written, and a way to fail. */
class MemorySink implements FileSink {
  /** What was written. */
  readonly parts: Uint8Array[] = []
  /** How many bytes. */
  total = 0
  /** The write that fails (counting from 1), or 0 for none. */
  failAt = 0
  /** How many writes there were. */
  writes = 0

  /**
   * A sink that holds `held` already (nothing by default).
   *
   * @param held the bytes it holds
   */
  constructor(held: Uint8Array | null = null) {
    if (held !== null) {
      this.parts.push(held)
      this.total = held.length
    }
  }

  /**
   * Takes the next bytes.
   *
   * @param bytes the bytes
   * @returns when they are taken
   */
  write(bytes: Uint8Array): Promise<void> {
    this.writes += 1

    if (this.failAt > 0 && this.writes === this.failAt) {
      return Promise.reject(new Error('no space left on device'))
    }
    this.parts.push(bytes)
    this.total += bytes.length

    return Promise.resolve()
  }

  /**
   * The first `n` bytes written, as one array (all by default).
   *
   * @param n how many
   * @returns the bytes
   */
  bytes(n = -1): Uint8Array {
    const out = new Uint8Array(this.total)
    let at = 0
    for (const part of this.parts) {
      out.set(part, at)
      at += part.length
    }

    return n < 0 ? out : out.slice(0, n)
  }
}

/**
 * `n` bytes that look like data and are the same on every run.
 *
 * @param n how many
 * @returns the bytes
 */
function content(n: number): Uint8Array {
  const out = new Uint8Array(n)
  let x = 12345
  for (let i = 0; i < n; i++) {
    x = (Math.imul(x, 1103515245) + 12345) & 0x7FFFFFFF
    out[i] = (x >> 16) & 0xFF
  }

  return out
}

/**
 * Whether two byte arrays hold the same bytes.
 *
 * @param a one
 * @param b the other
 * @returns true when they do
 */
function same(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i])
}

/**
 * A vehicle with a log of `n` bytes.
 *
 * @param n its size
 * @returns the rig
 */
function withLog(n: number): Rig {
  const r = rig()
  r.sim.fsFiles.set(LOG, content(n))

  return r
}

/**
 * The log on the rig's vehicle.
 *
 * @param r the rig
 * @returns the log
 */
function logOf(r: Rig): Uint8Array {
  const file = r.sim.fsFiles.get(LOG)
  if (file === undefined) {
    throw new Error('no log')
  }

  return file
}

/**
 * The last request the vehicle got.
 *
 * @param r the rig
 * @returns it, as the simulator logs it
 */
function lastRequest(r: Rig): string {
  return r.sim.ftpLog[r.sim.ftpLog.length - 1] ?? ''
}

/**
 * How many requests of an opcode the vehicle got.
 *
 * @param r the rig
 * @param opcode the opcode
 * @returns how many
 */
function asked(r: Rig, opcode: number): number {
  return r.sim.ftpLog.filter(line => line.startsWith(`${opcode} `)).length
}

/**
 * A download of the rig's log with a client with these options.
 *
 * @param r the rig
 * @param sink where it goes
 * @param options how to download
 * @param ftp how the client works
 * @returns the download
 */
function download(r: Rig, sink: FileSink, options: DownloadOptions, ftp = FAST): Promise<FileDownload> {
  return downloadFile(new FtpClient(r.gcs, VEHICLE, ftp), LOG, sink, options)
}

/**
 * The FtpError `work` fails with; the test fails when it does not fail, or fails otherwise.
 *
 * @param work what should fail
 * @returns the error
 */
async function failure(work: () => Promise<unknown>): Promise<FtpError> {
  try {
    await work()
  } catch (error) {
    if (error instanceof FtpError) {
      return error
    }
    throw error
  }
  throw new Error('it did not fail')
}

/**
 * The CRC-32 of `data`, a bit at a time: polynomial 0xEDB88320 reflected, no inversion at either end.
 *
 * @param data the bytes
 * @returns the CRC
 */
function crcBitByBit(data: Uint8Array): number {
  let c = 0
  for (const byte of data) {
    c ^= byte

    for (let k = 0; k < 8; k++) {
      c = (c & 1) === 0 ? c >>> 1 : (0xEDB88320 ^ (c >>> 1)) >>> 0
    }
  }

  return c
}

it('computes the CRC-32 ArduPilot gives (no inversion at either end)', () => {
  // CRC-32 as ArduPilot computes it: polynomial 0xEDB88320 reflected, no inversion at either end.
  expect(crc32Of(content(1000))).toBe(crcBitByBit(content(1000)))
  // The usual CRC-32 of "123456789" is 0xCBF43926 with both inversions; with none at the start, it is the CRC of the
  // inverted start state carried on: both ways of the same check, with the known value.
  const check = new TextEncoder().encode('123456789')
  const usual = new Crc32(0xFFFFFFFF)
  usual.update(check)
  // (`>>> 0`: JS's `^` gives a signed 32-bit number.)
  expect((usual.crc ^ 0xFFFFFFFF) >>> 0).toBe(0xCBF43926)
})

it('carries a CRC on over more bytes', () => {
  const data = content(5000)
  const first = new Crc32()
  first.update(data.slice(0, 1234))
  const more = new Crc32(first.crc)
  more.update(data.slice(1234, 5000))
  expect(more.crc).toBe(crc32Of(data))
})

it('downloads a file into the sink in order, and checks its size and the vehicle\'s CRC', async () => {
  const r = withLog(300_000)
  const sink = new MemorySink()
  const seen: number[] = []
  const got = await download(r, sink, { expectedSize: 300_000, progress: bytes => seen.push(bytes) })
  r.gcs.close()
  expect(same(sink.bytes(), logOf(r))).toBe(true)
  expect(`${got.size} ${got.resumedFrom} ${got.verified} ${got.estimate}`).toBe('300000 0 true 300000')
  expect(got.crc).toBe(crc32Of(logOf(r)))
  expect(seen.every((b, i) => i === 0 || b >= (seen[i - 1] ?? 0))).toBe(true)
  expect(seen.at(-1)).toBe(300_000)
  // The session is closed again.
  expect(r.sim.openFtpSessions()).toBe(0)
})

/**
 * Checks a download that goes on from what the sink holds, the first `startAt` bytes of the log.
 *
 * @param startAt what it holds
 */
async function checkGoesOnFrom(startAt: number): Promise<void> {
  const r = withLog(300_000)
  const file = logOf(r)
  const sink = new MemorySink(file.slice(0, startAt))
  const got = await download(r, sink, { startAt, crcAtStart: crc32Of(file.slice(0, startAt)), expectedSize: 300_000 })
  r.gcs.close()
  expect(same(sink.bytes(), file)).toBe(true)
  expect(got.resumedFrom).toBe(startAt)
  expect(got.verified).toBe(true)
  // The first burst began at the chunk that holds the byte after the ones held, not at the start of the file.
  const bursts = r.sim.ftpLog.filter(line => line.startsWith('15 '))
  expect(bursts[0]).toContain(`o${startAt - startAt % 239}`)
}

it('goes on from what the sink holds: from a chunk border, the middle of a chunk, and the end of the file', async () => {
  // From a multiple of the read size (239), from the middle of a chunk, from nothing, and from the whole file.
  for (const startAt of [0, 239 * 100, 239 * 100 + 17, 1, 238, 239, 239 * 1255]) {
    // eslint-disable-next-line no-await-in-loop -- one try after the other
    await checkGoesOnFrom(startAt)
  }
})

it('goes on from a sink that holds the whole file, and writes nothing', async () => {
  const r = withLog(2390)
  const file = logOf(r)
  const sink = new MemorySink(file)
  const got = await download(r, sink, { startAt: file.length, crcAtStart: crc32Of(file), expectedSize: 2390 })
  r.gcs.close()
  // Nothing more is written; the file is whole and checked.
  expect(sink.writes).toBe(0)
  expect(got.size).toBe(2390)
  expect(got.verified).toBe(true)
})

it('gives the same bytes when cancelled and resumed, and leaves no session open', async () => {
  const r = withLog(150_000)
  // Bursts of 100 packets, so that the file does not arrive in one go, and the cancel finds it part way.
  r.sim.ftpStallAfter = 100
  const file = logOf(r)
  const sink = new MemorySink()
  const stop = new AbortController()
  const options: DownloadOptions = { expectedSize: 150_000, progress: bytes => bytes > 40_000 && stop.abort() }
  const e = await failure(() => download(r, sink, options, { ...FAST, signal: stop.signal }))
  expect(e.code).toBe('FTP_ABORTED')
  expect(r.sim.openFtpSessions()).toBe(0)
  // The sink holds a prefix of the file, no more than what arrived.
  expect(sink.total > 0 && sink.total < 150_000).toBe(true)
  expect(same(sink.bytes(), file.slice(0, sink.total))).toBe(true)
  const held = sink.total
  const got = await download(r, sink, { startAt: held, crcAtStart: crc32Of(sink.bytes()), expectedSize: 150_000 })
  r.gcs.close()
  expect(same(sink.bytes(), file)).toBe(true)
  expect(got.resumedFrom).toBe(held)
  expect(got.verified).toBe(true)
  expect(r.sim.openFtpSessions()).toBe(0)
})

it('downloads on a link that loses packets', async () => {
  const r = withLog(100_000)
  r.sim.ftpLoss = 5
  const sink = new MemorySink()
  const got = await download(r, sink, { expectedSize: 100_000 }, { timeoutMs: 100, retries: 20, session: 7 })
  r.gcs.close()
  expect(same(sink.bytes(), logOf(r))).toBe(true)
  expect(got.verified).toBe(true)
  expect(got.reads + got.bursts > 1).toBe(true)
})

it('resumes on a link that loses packets', async () => {
  const r = withLog(200_000)
  r.sim.ftpLoss = 15
  const file = logOf(r)
  const sink = new MemorySink(file.slice(0, 77_777))
  const options = { startAt: 77_777, crcAtStart: crc32Of(file.slice(0, 77_777)), expectedSize: 200_000 }
  await download(r, sink, options, { timeoutMs: 100, retries: 20, session: 7 })
  r.gcs.close()
  expect(same(sink.bytes(), file)).toBe(true)
})

it('refuses a file of another size than the one expected', async () => {
  const r = withLog(5000)
  expect((await failure(() => download(r, new MemorySink(), { expectedSize: 4000 }))).code).toBe('FTP_SIZE')
  r.gcs.close()
  expect(r.sim.openFtpSessions()).toBe(0)
})

it('refuses a CRC that is not the bytes\' (FTP_CRC)', async () => {
  const r = withLog(5000)
  r.sim.ftpMode = 'badcrc'
  expect((await failure(() => download(r, new MemorySink(), { expectedSize: 5000 }))).code).toBe('FTP_CRC')
  r.gcs.close()
})

it('catches a resume whose held part is not the file\'s start', async () => {
  // A resume whose CRC of the held part is wrong (the sink holds something else than the file's start) is caught at the
  // end.
  const r = withLog(5000)
  const wrong = new Uint8Array(1000)
  const options = { startAt: 1000, crcAtStart: crc32Of(wrong), expectedSize: 5000 }
  expect((await failure(() => download(r, new MemorySink(wrong), options))).code).toBe('FTP_CRC')
  r.gcs.close()
})

it('is not verified when the vehicle cannot give the CRC, and says why', async () => {
  const r = withLog(5000)
  r.sim.ftpMode = 'nocrc'
  const sink = new MemorySink()
  const got = await download(r, sink, { expectedSize: 5000 })
  r.gcs.close()
  expect(same(sink.bytes(), logOf(r))).toBe(true)
  expect(got.verified).toBe(false)
  expect(got.crcError.startsWith('FTP_UNKNOWN_COMMAND')).toBe(true)
})

it('does not ask for the CRC when told not to', async () => {
  const r = withLog(5000)
  const got = await download(r, new MemorySink(), { expectedSize: 5000, checkCrc: false })
  r.gcs.close()
  expect(got.verified).toBe(false)
  expect(asked(r, 14)).toBe(0)
})

it('ends as FTP_SINK when the sink fails, and closes the session', async () => {
  const r = withLog(100_000)
  const sink = new MemorySink()
  sink.failAt = 3
  const e = await failure(() => download(r, sink, { expectedSize: 100_000 }))
  expect(e.code).toBe('FTP_SINK')
  expect(e.message).toContain('no space left')
  r.gcs.close()
  expect(r.sim.openFtpSessions()).toBe(0)
})

it('refuses a file shorter than what the sink holds, and writes nothing', async () => {
  const r = withLog(1000)
  const sink = new MemorySink()
  expect((await failure(() => download(r, sink, { startAt: 5000, expectedSize: -1 }))).code).toBe('FTP_PROTOCOL')
  r.gcs.close()
  expect(sink.writes).toBe(0)
})

it('fails for a file that is not there', async () => {
  const r = rig()
  const e = await failure(() => downloadFile(new FtpClient(r.gcs, VEHICLE, FAST), '/APM/LOGS/NOPE.BIN', new MemorySink()))
  expect(`${e.code} ${e.errno}`).toBe('FTP_ERRNO 2')
  r.gcs.close()
})

it('gives up on a vehicle that goes quiet, and closes the session', async () => {
  const r = withLog(100_000)
  r.sim.ftpMode = 'silent'
  const quick = { timeoutMs: 50, retries: 1, session: 7 }
  const e = await failure(() => download(r, new MemorySink(), { expectedSize: 100_000 }, quick))
  expect(e.code).toBe('FTP_TIMEOUT')
  r.gcs.close()
  expect(r.sim.openFtpSessions()).toBe(0)
})

it('stops after a few bursts when one piece never arrives, keeping the file in order up to it', async () => {
  const r = withLog(400_000)
  const file = logOf(r)
  // The piece at 23900 is never sent; all the others arrive, again and again, burst after burst: that is no progress.
  r.sim.ftpDrop = 239 * 100
  const sink = new MemorySink()
  const e = await failure(() => download(r, sink, { expectedSize: 400_000 }, { timeoutMs: 60, retries: 2, session: 7 }))
  expect(e.code).toBe('FTP_TIMEOUT')
  r.gcs.close()
  // The file in order up to the missing piece is in the sink, and only that.
  expect(sink.total).toBe(239 * 100)
  expect(same(sink.bytes(), file.slice(0, 239 * 100))).toBe(true)
  expect(r.sim.openFtpSessions()).toBe(0)
  // Three bursts, not one for every chunk that arrived.
  expect(r.sim.ftpBursts <= 4).toBe(true)
})

it('bounds what is held ahead of a piece that never arrives', async () => {
  const r = withLog(400_000)
  r.sim.ftpDrop = 239 * 10
  const sink = new MemorySink()
  // 20 000 bytes may be held ahead of the front; the burst brings far more.
  const options: DownloadOptions = { expectedSize: -1, crcWaitMs: 30_000, maxAheadBytes: 20_000 }
  const e = await failure(() => download(r, sink, options, { timeoutMs: 60, retries: 5, session: 7 }))
  expect(e.code).toBe('FTP_TIMEOUT')
  expect(e.message).toContain('held beyond')
  r.gcs.close()
  expect(sink.total).toBe(239 * 10)
})

it('refuses a file longer than expected as the data arrives, writing nothing past the size', async () => {
  const r = withLog(2_000_000)
  const sink = new MemorySink()
  expect((await failure(() => download(r, sink, { expectedSize: 1000 }))).code).toBe('FTP_SIZE')
  r.gcs.close()
  // Nothing past the size expected reached the sink; the chunk that goes past it is refused whole.
  expect(sink.total <= 1000).toBe(true)
  expect(r.sim.openFtpSessions()).toBe(0)
})

it('refuses a file just longer than expected', async () => {
  const r = withLog(5000)
  const sink = new MemorySink()
  expect((await failure(() => download(r, sink, { expectedSize: 4990 }))).code).toBe('FTP_SIZE')
  r.gcs.close()
  expect(sink.total <= 4990).toBe(true)
})

it('refuses a vehicle that sends data without end when the size is known', async () => {
  const r = withLog(5000)
  r.sim.ftpMode = 'endless'
  const sink = new MemorySink()
  expect((await failure(() => download(r, sink, { expectedSize: 5000 }))).code).toBe('FTP_SIZE')
  r.gcs.close()
  expect(sink.total <= 5000).toBe(true)
})

it('ends the vehicle\'s session after asking for a CRC, also when that fails', async () => {
  const r = withLog(5000)
  const client = new FtpClient(r.gcs, VEHICLE, FAST)
  const crc = await client.calcCrc32(LOG)
  expect(crc).toBe(crc32Of(logOf(r)))
  expect(lastRequest(r).startsWith('1 s0')).toBe(true)
  expect((await failure(() => client.calcCrc32('/APM/LOGS/NOPE.BIN'))).code).toBe('FTP_ERRNO')
  r.gcs.close()
  expect(lastRequest(r).startsWith('1 s0')).toBe(true)
})

it('asks for the CRC once, so that the wait is bounded', async () => {
  const r = withLog(5000)
  r.sim.ftpMode = 'silent'
  const client = new FtpClient(r.gcs, VEHICLE, { timeoutMs: 50, retries: 3, session: 7 })
  expect((await failure(() => client.calcCrc32(LOG, 120))).code).toBe('FTP_TIMEOUT')
  r.gcs.close()
  expect(asked(r, 14)).toBe(1)
})

it('asks for the CRC again once when it is answered with Fail, after a reset of the sessions', async () => {
  const r = withLog(5000)
  r.sim.ftpFailCrcs = 1
  const crc = await new FtpClient(r.gcs, VEHICLE, FAST).calcCrc32(LOG)
  r.gcs.close()
  expect(crc).toBe(crc32Of(logOf(r)))
  // Asked, refused, a reset, asked again; the session is ended.
  const lines = r.sim.ftpLog.filter(line => line.startsWith('14 ') || line.startsWith('2 '))
  expect(lines.map(line => line.split(' ')[0]).join(',')).toBe('14,2,14')
  expect(lastRequest(r).startsWith('1 s0')).toBe(true)
})

it('fails when the CRC stays refused with Fail, after two asks', async () => {
  const r = withLog(5000)
  r.sim.ftpFailCrcs = 5
  expect((await failure(() => new FtpClient(r.gcs, VEHICLE, FAST).calcCrc32(LOG))).code).toBe('FTP_FAILED')
  r.gcs.close()
  expect(asked(r, 14)).toBe(2)
})

it('takes an empty file', async () => {
  const r = withLog(0)
  const sink = new MemorySink()
  const got = await download(r, sink, { expectedSize: 0 })
  r.gcs.close()
  expect(got.size).toBe(0)
  expect(sink.total).toBe(0)
  expect(got.verified).toBe(true)
})
