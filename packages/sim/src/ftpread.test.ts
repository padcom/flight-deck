// Reading a whole file with burst reads, against the simulated vehicle (with the losses and stalls it can be asked for).
import { MavLinkConnection, MavParamType, MemoryStream, delay } from '@flight-deck/mavlink'
import {
  FtpClient, FtpError, ReadState, TypedParamValue, decodeParamPack, readFile, type FtpFileResult, type ReadFileOptions,
  type Target,
} from '@flight-deck/vehicle'
import { expect, it } from 'vitest'
import { SimulatedAutopilot, type SimParam } from './simulator'

const VEHICLE: Target = { system: 1, component: 1 }
const PATH = '@PARAM/param.pck'

/** A ground station and a simulated vehicle, both running. */
interface Rig {
  /** The ground station's connection. */
  gcs: MavLinkConnection
  /** The vehicle. */
  sim: SimulatedAutopilot
}

/**
 * A ground station and a vehicle with these parameters on the two ends of a pipe, both running.
 *
 * @param params the vehicle's parameters
 * @returns the two
 */
function rig(params: SimParam[]): Rig {
  const [gcsEnd, simEnd] = MemoryStream.pair()
  const gcs = new MavLinkConnection(gcsEnd)
  const sim = new SimulatedAutopilot(simEnd, params)
  void gcs.run()
  void sim.conn.run()

  return { gcs, sim }
}

/**
 * `count` integer parameters.
 *
 * @param count how many
 * @returns them
 */
function many(count: number): SimParam[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `P${i % 90}_V${i}`,
    value: TypedParamValue.int(i - 500, MavParamType.INT32),
  }))
}

/**
 * `n` bytes that look like nothing in particular but are the same every time.
 *
 * @param n how many
 * @returns the bytes
 */
function bytesOf(n: number): Uint8Array {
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
 * A client for the rig's vehicle.
 *
 * @param r the rig
 * @param signal what cancels it
 * @returns the client
 */
function clientOf(r: Rig, signal: AbortSignal | null = null): FtpClient {
  return new FtpClient(r.gcs, VEHICLE, { timeoutMs: 100, retries: 4, session: 7, signal })
}

/**
 * The item at `i`; the test fails when there is none.
 *
 * @param list the list
 * @param i the index
 * @returns the item
 */
function nth<T>(list: T[], i: number): T {
  const item = list[i]
  if (item === undefined) {
    throw new Error(`no item ${i}`)
  }

  return item
}

/**
 * The last request the vehicle got.
 *
 * @param sim the vehicle
 * @returns it, as the simulator logs it
 */
function lastRequest(sim: SimulatedAutopilot): string {
  return sim.ftpLog[sim.ftpLog.length - 1] ?? ''
}

/**
 * How a read went, as one line (Pikoc printed it; here it goes into the test's message).
 *
 * @param label what was read
 * @param got how it went
 * @returns the line
 */
function throughput(label: string, got: FtpFileResult): string {
  const kbps = got.elapsedMs > 0 ? got.data.length * 1000 / got.elapsedMs / 1024 : 0

  return `${label}: ${got.data.length} bytes in ${got.elapsedMs} ms (${kbps} KiB/s), ${got.bursts} bursts, ${got.reads} reads, `
    + `${got.packets} packets`
}

/**
 * What ends a read, as an error code ("read" when it ends well).
 *
 * @param work the read
 * @returns the code
 */
async function endOf(work: () => Promise<unknown>): Promise<string> {
  try {
    await work()

    return 'read'
  } catch (error) {
    if (error instanceof FtpError) {
      return error.code
    }
    throw error
  }
}

/**
 * What ends a read, as an error code, for the tests of a hostile vehicle.
 *
 * @param r the rig
 * @param maxBytes the most the file may hold
 * @param progress the progress callback
 * @returns the code
 */
function codeOf(r: Rig, maxBytes: number, progress: (bytes: number, estimate: number) => void = () => undefined):
Promise<string> {
  const client = new FtpClient(r.gcs, VEHICLE, { timeoutMs: 60, retries: 1, session: 7 })

  return endOf(() => readFile(client, PATH, { progress, silenceMs: 40, maxBytes }))
}

it('reads the packed parameter file in one burst and leaves no session open', async () => {
  const r = rig(many(1500))
  const got = await readFile(clientOf(r), PATH, { silenceMs: 2000 })
  r.gcs.close()
  const pack = decodeParamPack(got.data)
  expect(pack.params.length).toBe(1500)
  // (A silence window long enough for a slow runner: the file comes in one burst.)
  expect(got.bursts <= 2).toBe(true)
  expect(got.reads <= 1).toBe(true)
  // Reset, open, one burst, terminate: the session is closed again, and every read used the one size.
  expect(r.sim.openFtpSessions()).toBe(0)
  const reads = r.sim.ftpLog.filter(line => line.startsWith('15 ') || line.startsWith('5 '))
  expect(reads.every(line => line.endsWith('n239'))).toBe(true)
  expect(lastRequest(r.sim).startsWith('1 ')).toBe(true)
})

/**
 * A file of about 1 MB, as one read with `loss` percent of the packets dropped: the bytes are those of the file,
 * whatever the loss.
 *
 * @param loss the loss (percent)
 */
async function readsABigFileWithLoss(loss: number): Promise<void> {
  const r = rig(many(1))
  const file = bytesOf(1_000_000)
  r.sim.ftpFile = file
  r.sim.ftpLoss = loss
  // With loss, a burst whose last packet is lost ends by silence: a shorter window keeps the test quick.
  const got = await readFile(clientOf(r), PATH, { silenceMs: loss === 0 ? 2000 : 300 })
  r.gcs.close()
  expect(same(got.data, file), throughput(`1 MB at ${loss}% loss`, got)).toBe(true)
  // More than 2000 packets of 239 bytes: the first burst ends at its 2000th packet, the file does not.
  expect(got.bursts >= 3 || loss > 0).toBe(true)
  expect(r.sim.openFtpSessions()).toBe(0)
}

it('reads a 1 MB file, the same bytes with no loss', async () => {
  await readsABigFileWithLoss(0)
})

it('reads a 1 MB file, the same bytes with 5% loss', async () => {
  await readsABigFileWithLoss(5)
})

it('reads a 1 MB file, the same bytes with 20% loss', async () => {
  await readsABigFileWithLoss(20)
})

/**
 * The fewest bursts a file of this length takes: a file of exactly 2000 chunks has no end in its first burst
 * (burst_complete on the 2000th packet), a second finds it; two full bursts of 2000 and the one that finds the end for
 * 239 * 4000.
 *
 * @param length the file's length
 * @returns the bursts
 */
function leastBursts(length: number): number {
  return 1 + Math.min(2, Math.floor(length / (239 * 2000)))
}

it('reads files that end around the 2000-packet limit of a burst', async () => {
  // Files that end where a burst ends: 2000 packets exactly, one more byte, one packet more.
  for (const length of [239 * 2000 - 1, 239 * 2000, 239 * 2000 + 1, 239 * 2001, 239 * 4000]) {
    const r = rig(many(1))
    const file = bytesOf(length)
    r.sim.ftpFile = file
    // A long silence window: a slow runner that pauses between packets must not end a burst early (that would add a
    // burst).
    // eslint-disable-next-line no-await-in-loop -- one try after the other
    const got = await readFile(clientOf(r), PATH, { silenceMs: 2000 })
    r.gcs.close()
    expect(same(got.data, file)).toBe(true)
    // At least that many bursts; a few more are allowed.
    const least = leastBursts(length)
    expect(got.bursts >= least && got.bursts <= least + 2).toBe(true)
  }
})

it('reads an empty file', async () => {
  const r = rig(many(1))
  r.sim.ftpFile = new Uint8Array(0)
  const got = await readFile(clientOf(r), PATH, { silenceMs: 2000 })
  r.gcs.close()
  expect(got.data.length).toBe(0)
})

it('asks again from the first missing chunk after a burst that stalled', async () => {
  const r = rig(many(1))
  const file = bytesOf(239 * 20 + 100)
  r.sim.ftpFile = file
  // Every burst stops after 3 packets with no end: the next is asked from the first chunk that is missing.
  r.sim.ftpStallAfter = 3
  const got = await readFile(clientOf(r), PATH, { silenceMs: 150 })
  r.gcs.close()
  expect(same(got.data, file)).toBe(true)
  // 3 chunks of 239 a burst, 21 chunks: at least 7 bursts (a pause on a slow runner may add some).
  expect(got.bursts >= 7).toBe(true)
  // Every burst is asked from the first missing chunk: a multiple of 3 chunks, never going back.
  const bursts = r.sim.ftpLog.filter(line => line.startsWith('15 '))
  const offsets = bursts.map(line => Number.parseInt(nth(line.split(' '), 2).slice(1), 10))
  expect(offsets[0]).toBe(0)
  expect(offsets.every(o => o % 717 === 0)).toBe(true)
  expect(offsets.every((o, i) => i === 0 || o >= nth(offsets, i - 1))).toBe(true)
  expect(offsets[offsets.length - 1]).toBe(4302)
})

it('fills a few gaps and brings the file complete', async () => {
  const r = rig(many(1))
  const file = bytesOf(239 * 40)
  r.sim.ftpFile = file
  r.sim.ftpLoss = 5
  const got = await readFile(clientOf(r), PATH, { silenceMs: 300 })
  r.gcs.close()
  expect(same(got.data, file)).toBe(true)
  // 40 chunks and a few losses: what is missing is read one by one, or asked in a new burst (more than 4 gaps), and all
  // arrives.
  expect(got.bursts >= 1).toBe(true)
})

it('reports progress as data arrives, ending at the file\'s size', async () => {
  const r = rig(many(3000))
  const seen: number[] = []
  const estimates: number[] = []
  const progress = (b: number, e: number): void => {
    seen.push(b)
    estimates.push(e)
  }
  const got = await readFile(clientOf(r), PATH, { progress, silenceMs: 100 })
  r.gcs.close()
  expect(seen.length > 1).toBe(true)
  expect(seen.every((b, i) => i === 0 || b >= nth(seen, i - 1))).toBe(true)
  expect(seen[seen.length - 1]).toBe(got.data.length)
  expect(estimates[0]).toBe(got.estimate)
  expect(got.estimate).toBe(3000 * 12)
})

it('cancels in the middle of a burst, and still terminates the session', async () => {
  const r = rig(many(1))
  r.sim.ftpFile = bytesOf(1_000_000)
  // A burst that goes on for a good while: cancel in the middle of it.
  const ac = new AbortController()
  const progress = (b: number): void => {
    if (b > 20000 && !ac.signal.aborted) {
      ac.abort()
    }
  }
  expect(await endOf(() => readFile(clientOf(r, ac.signal), PATH, { progress, silenceMs: 100 }))).toBe('FTP_ABORTED')
  await delay(50)
  r.gcs.close()
  // The terminate was sent after the cancel, and the vehicle's session is closed.
  expect(lastRequest(r.sim).startsWith('1 ')).toBe(true)
  expect(r.sim.openFtpSessions()).toBe(0)
})

it('cancels before it starts', async () => {
  const r = rig(many(1))
  const ac = new AbortController()
  ac.abort()
  expect(await endOf(() => readFile(clientOf(r, ac.signal), PATH))).toBe('FTP_ABORTED')
  r.gcs.close()
})

it('terminates the session after an error', async () => {
  const r = rig(many(1))
  r.sim.ftpMode = 'unsupported'
  expect(await endOf(() => readFile(clientOf(r), '@PARAM/param.pck'))).toBe('FTP_ERRNO')
  r.gcs.close()
  expect(lastRequest(r.sim).startsWith('1 ')).toBe(true)
  const missing = rig(many(1))
  expect(await endOf(() => readFile(clientOf(missing), '@PARAM/nothing.pck'))).toBe('FTP_ERRNO')
  missing.gcs.close()
})

it('gives up when a vehicle brings nothing', async () => {
  const r = rig(many(1))
  r.sim.ftpFile = bytesOf(2000)
  r.sim.ftpStallAfter = 1
  // One packet a burst, and that one packet is lost every time: no progress.
  r.sim.ftpLoss = 100
  const client = new FtpClient(r.gcs, VEHICLE, { timeoutMs: 40, retries: 1, session: 7 })
  expect(await endOf(() => readFile(client, PATH, { silenceMs: 30 }))).toBe('FTP_TIMEOUT')
  r.gcs.close()
})

it('gives up on a vehicle that repeats what it sent, and terminates', async () => {
  const r = rig(many(1))
  r.sim.ftpFile = bytesOf(239 * 30)
  r.sim.ftpMode = 'repeat'
  const started = Date.now()
  const code = await codeOf(r, 16_777_216)
  // The same chunk, over and over, never ends a burst by itself, and is never new data: the read gives up.
  r.sim.ftpMode = 'ok'
  await delay(50)
  r.gcs.close()
  expect(code).toBe('FTP_TIMEOUT')
  expect(Date.now() - started < 5000).toBe(true)
  expect(r.sim.openFtpSessions()).toBe(0)
})

it('refuses a file that has no end, at the most a file may hold', async () => {
  const r = rig(many(1))
  r.sim.ftpFile = bytesOf(239 * 30)
  r.sim.ftpMode = 'endless'
  const code = await codeOf(r, 100_000)
  r.sim.ftpMode = 'ok'
  await delay(50)
  r.gcs.close()
  // Distinct offsets for ever: refused at the most a file may hold, nothing past it is kept.
  expect(code).toBe('FTP_PROTOCOL')
  expect(r.sim.openFtpSessions()).toBe(0)
})

it('gives up when the time for the whole read is up, whatever the vehicle sends', async () => {
  const r = rig(many(50))
  r.sim.ftpMode = 'endless'
  const client = new FtpClient(r.gcs, VEHICLE, { timeoutMs: 100, retries: 4, session: 7 })
  const started = Date.now()
  // Nothing but the time limit: the whole 16 MB are allowed, and it comes first.
  const options: ReadFileOptions = { silenceMs: 2000, maxBytes: 16_777_216, deadlineMs: 300 }
  const code = await endOf(() => readFile(client, PATH, options))
  r.gcs.close()
  expect(code).toBe('FTP_TIMEOUT')
  expect(Date.now() - started < 5000).toBe(true)
  expect(r.sim.openFtpSessions()).toBe(0)
})

it('refuses a file much bigger than the size the vehicle gave, sooner than the maximum', async () => {
  const r = rig(many(50))
  r.sim.ftpMode = 'endless'
  const client = new FtpClient(r.gcs, VEHICLE, { timeoutMs: 100, retries: 4, session: 7 })
  // 50 parameters are 600 bytes by the vehicle's reckoning: four times that is under 256 kB, the least a bound is.
  const options: ReadFileOptions = { silenceMs: 2000, maxBytes: 16_777_216, deadlineMs: 60_000, estimateFactor: 4 }
  const code = await endOf(() => readFile(client, PATH, options))
  r.gcs.close()
  expect(code).toBe('FTP_PROTOCOL')
  expect(r.sim.openFtpSessions()).toBe(0)
})

it('does not bound a file by the size the vehicle gave when it is not asked to', async () => {
  const r = rig(many(50))
  r.sim.ftpFile = bytesOf(300_000)
  // The size given on opening (a made-up 12 bytes a "parameter" of the bytes) is small, but without a factor it means
  // nothing.
  const got = await readFile(clientOf(r), PATH, { silenceMs: 2000 })
  r.gcs.close()
  expect(got.data.length).toBe(300_000)
})

it('refuses a file over the maximum size, and reads one under it', async () => {
  const r = rig(many(1))
  r.sim.ftpFile = bytesOf(50_000)
  expect(await codeOf(r, 10_000)).toBe('FTP_PROTOCOL')
  expect(r.sim.openFtpSessions()).toBe(0)
  // The same file under a maximum that holds it.
  expect(await codeOf(r, 50_000)).toBe('read')
  r.gcs.close()
})

it('terminates the session when the progress callback throws', async () => {
  const r = rig(many(1))
  r.sim.ftpFile = bytesOf(100_000)
  const code = await codeOf(r, 16_777_216, () => {
    throw new Error('the callback broke')
  })
  r.gcs.close()
  expect(code).toBe('FTP_CALLBACK')
  expect(r.sim.openFtpSessions()).toBe(0)
  expect(lastRequest(r.sim).startsWith('1 ')).toBe(true)
})

/**
 * A chunk of `size` bytes, every one `fill`.
 *
 * @param size its size
 * @param fill its bytes
 * @returns the chunk
 */
function chunkOf(size: number, fill: number): Uint8Array {
  return new Uint8Array(size).fill(fill)
}

/**
 * A read of chunks of 10 bytes.
 *
 * @returns it
 */
function stateOf(): ReadState {
  return new ReadState(10, 7, VEHICLE)
}

it('assemble chunks that arrive in any order, and count one that arrives twice once', () => {
  const s = stateOf()
  // 5 chunks of 10 and a last one of 4, in an order that is nothing like the file's.
  for (const k of [3, 1, 5, 0, 4]) {
    s.accept(k * 10, chunkOf(k === 5 ? 4 : 10, k))
  }
  // The end is known (the short chunk), and chunk 2 is missing: not complete.
  expect(s.complete()).toBe(false)
  expect(s.holes(4).join(',')).toBe('20')
  s.accept(20, chunkOf(10, 2))
  expect(s.complete()).toBe(true)
  const file = s.assemble()
  expect(file.length).toBe(54)
  expect(file[0]).toBe(0)
  expect(file[25]).toBe(2)
  expect(file[53]).toBe(5)
  // A chunk that arrives twice counts once.
  s.accept(20, chunkOf(10, 9))
  expect(s.assemble()[25]).toBe(2)
  expect(s.bytes).toBe(54)
})

it('know the end of the file only as complete when no chunk is missing before it', () => {
  const s = stateOf()
  s.accept(0, chunkOf(10, 1))
  s.accept(30, chunkOf(10, 4))
  // EndOfFile at 40, with the chunks at 10 and 20 missing: the end is known, the file is not complete.
  s.setEnd(40)
  expect(s.end).toBe(40)
  expect(s.complete()).toBe(false)
  expect(s.holes(4).join(',')).toBe('10,20')
  s.accept(10, chunkOf(10, 2))
  expect(s.complete()).toBe(false)
  s.accept(20, chunkOf(10, 3))
  expect(s.complete()).toBe(true)
  expect(s.assemble().length).toBe(40)
  // An end where the data stops short of it, or beyond: the vehicle contradicts itself.
  const t = stateOf()
  t.accept(0, chunkOf(10, 1))
  t.accept(10, chunkOf(10, 1))
  t.setEnd(15)
  expect(t.failure).not.toBeNull()
  const u = stateOf()
  u.setEnd(20)
  u.setEnd(30)
  expect(u.failure).not.toBeNull()
  const v = stateOf()
  v.setEnd(20)
  v.accept(30, chunkOf(10, 1))
  expect(v.failure).not.toBeNull()
})

it('complete an empty file at its end', () => {
  const s = stateOf()
  expect(s.complete()).toBe(false)
  s.setEnd(0)
  expect(s.complete()).toBe(true)
  expect(s.assemble().length).toBe(0)
})

it('refuse a chunk that is not at a multiple of the read size', () => {
  const s = stateOf()
  s.accept(5, chunkOf(10, 1))
  expect(s.failure).not.toBeNull()
})

it('need the end from the vehicle after a full chunk', () => {
  const s = stateOf()
  s.accept(0, chunkOf(10, 1))
  s.accept(10, chunkOf(10, 2))
  // Two full chunks: the file may go on. Only the Nack EndOfFile says it ends at 20.
  expect(s.complete()).toBe(false)
  s.setEnd(20)
  expect(s.complete()).toBe(true)
})

it('refuse data and an end past the maximum size', () => {
  const s = new ReadState(10, 7, VEHICLE, { max: 25 })
  s.accept(0, chunkOf(10, 1))
  s.accept(10, chunkOf(10, 2))
  expect(s.failure).toBeNull()
  s.accept(20, chunkOf(10, 3))
  expect(s.failure).not.toBeNull()
  expect(s.bytes).toBe(20)
  const t = new ReadState(10, 7, VEHICLE, { max: 25 })
  t.setEnd(30)
  expect(t.failure).not.toBeNull()
})
