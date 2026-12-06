// The recorder: the bytes of a record are the timestamp (8 bytes, big-endian, microseconds) and the frame as it was;
// batches go to the sink when they are large enough or old enough; a sink that fails stops the recording and says so; and
// a link to a `SimulatedAutopilot` recorded through a `TlogTap` (in and out) or `attach` reads back as exactly the frames
// that passed.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import {
  Heartbeat, MavAutopilot, MavLinkConnection, MavLinkProtocolV2, MavType, MemoryStream, type Received, TlogReader,
  type TlogRecord, TlogRecorder, type TlogSink, TlogTap, copyInto, delay,
} from '@flight-deck/mavlink'
import { createTlog, openTlog } from '@flight-deck/transports'
import { SimulatedAutopilot } from './simulator'

/** 2026-11-12 in microseconds since 1970. */
const T0 = 1794500000000000

/** A sink that keeps what it is given, each write apart; one that fails from the `failAt`-th write on (1 is the first). */
class MemorySink implements TlogSink {
  /** The writes. */
  readonly writes: Uint8Array[] = []
  /** How many times it was closed. */
  closed = 0
  /** The write it fails from (0: none). */
  failAt = 0
  /** A write takes this long (ms). */
  slowMs = 0
  /** How many writes were under way at once, at most. */
  mostBusy = 0
  private busy = 0

  /**
   * Keeps the bytes, or fails.
   *
   * @param bytes the bytes
   */
  async write(bytes: Uint8Array): Promise<void> {
    if (this.failAt > 0 && this.writes.length + 1 >= this.failAt) {
      throw new Error('disk full')
    }
    this.busy += 1
    this.mostBusy = Math.max(this.mostBusy, this.busy)

    if (this.slowMs > 0) {
      await delay(this.slowMs)
    }
    this.writes.push(bytes)
    this.busy -= 1
  }

  /** Counts the close. */
  async close(): Promise<void> {
    this.closed += await Promise.resolve(1)
  }

  /**
   * Everything written, in one.
   *
   * @returns the bytes
   */
  all(): Uint8Array {
    const out = new Uint8Array(this.writes.reduce((n, w) => n + w.length, 0))
    let at = 0
    for (const w of this.writes) {
      copyInto(out, w, at)
      at += w.length
    }

    return out
  }
}

/**
 * A ground station's heartbeat.
 *
 * @returns the message
 */
function gcsHeartbeat(): Heartbeat {
  const h = new Heartbeat()
  h.type = MavType.GCS
  h.autopilot = MavAutopilot.INVALID
  h.mavlinkVersion = 3

  return h
}

/**
 * A ground station's heartbeat frame.
 *
 * @param seq its sequence number
 * @returns the frame
 */
function heartbeatFrame(seq: number): Uint8Array {
  return new MavLinkProtocolV2(255, 190).serialize(gcsHeartbeat(), seq)
}

/**
 * Every record of `bytes`.
 *
 * @param bytes the recording
 * @returns the records
 */
function recordsOf(bytes: Uint8Array): TlogRecord[] {
  const reader = new TlogReader({ nowUs: T0 })
  reader.push(bytes)
  reader.finish()
  const out: TlogRecord[] = []
  for (let r = reader.next(); r !== null; r = reader.next()) {
    out.push(r)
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
function same(a: Uint8Array | undefined, b: Uint8Array | undefined): boolean {
  return a !== undefined && b !== undefined && Buffer.from(a).equals(b)
}

const dir = { path: '' }

beforeAll(async () => {
  dir.path = await mkdtemp(join(tmpdir(), 'flight-deck-tlogrecorder-'))
})

afterAll(async () => {
  await rm(dir.path, { recursive: true, force: true })
})

/**
 * A file in the test's temporary directory.
 *
 * @param name its name
 * @returns the path
 */
function temp(name: string): string {
  return join(dir.path, `${name}.tlog`)
}

it('writes an 8-byte big-endian microsecond timestamp and the frame unchanged', async () => {
  const sink = new MemorySink()
  const rec = new TlogRecorder(sink)
  const frame = heartbeatFrame(7)
  // Pikoc used 0x0102030405060708, past 2 ** 53: a JS number cannot hold it exactly, so a time with 8 telling bytes that
  // fits is used instead.
  rec.write(frame, 0x0001020304050607)
  rec.write(frame, T0)
  await rec.close()
  const bytes = sink.all()
  expect(bytes.length).toBe(2 * (8 + frame.length))
  // The timestamp is big-endian, the frame follows unchanged.
  expect([...bytes.slice(0, 8)].join(',')).toBe('0,1,2,3,4,5,6,7')
  expect(same(bytes.slice(8, 8 + frame.length), frame)).toBe(true)
  const back = recordsOf(bytes)
  expect(back.length).toBe(2)
  expect(back[1]!.timeUs).toBe(T0)
  expect(same(back[1]!.frame, frame)).toBe(true)
  expect(`${rec.records} ${rec.lost} ${rec.bytesWritten} ${sink.closed}`).toBe(`2 0 ${bytes.length} 1`)
})

it('stamps a frame with its clock', async () => {
  const sink = new MemorySink()
  const clock = { now: T0 }
  const rec = new TlogRecorder(sink, { clock: () => clock.now })
  rec.write(heartbeatFrame(0))
  clock.now += 1234
  rec.write(heartbeatFrame(1))
  await rec.close()
  expect(recordsOf(sink.all()).map(r => r.timeUs - T0).join(',')).toBe('0,1234')
})

it('stamps with the time since 1970 by default', async () => {
  const sink = new MemorySink()
  const rec = new TlogRecorder(sink)
  const before = Date.now() * 1000
  rec.write(heartbeatFrame(0))
  const after = Date.now() * 1000
  await rec.close()
  const t = recordsOf(sink.all())[0]!.timeUs
  expect(t >= before && t <= after).toBe(true)
})

it('writes a batch as soon as it is large enough', async () => {
  const sink = new MemorySink()
  const frame = heartbeatFrame(0)
  // Two records make a batch: the third waits for the timer (which is far away).
  const rec = new TlogRecorder(sink, { flushBytes: 2 * (8 + frame.length), flushMs: 60000 })
  rec.write(frame, T0)
  expect(sink.writes.length).toBe(0)
  rec.write(frame, T0 + 1)
  rec.write(frame, T0 + 2)
  await delay(5)
  expect(sink.writes.length).toBe(1)
  expect(sink.writes[0]!.length).toBe(2 * (8 + frame.length))
  expect(rec.waiting).toBe(8 + frame.length)
  await rec.close()
  expect(sink.writes.length).toBe(2)
  expect(recordsOf(sink.all()).length).toBe(3)
})

it('writes a batch at most flushMs after its first frame', async () => {
  const sink = new MemorySink()
  const rec = new TlogRecorder(sink, { flushMs: 30 })
  rec.write(heartbeatFrame(0), T0)
  await delay(5)
  // Not yet: the batch is young and small.
  expect(sink.writes.length).toBe(0)
  rec.write(heartbeatFrame(1), T0 + 1)
  await delay(80)
  // The timer of the first frame took both.
  expect(sink.writes.length).toBe(1)
  expect(recordsOf(sink.all()).length).toBe(2)
  expect(rec.waiting).toBe(0)
  rec.write(heartbeatFrame(2), T0 + 2)
  await delay(80)
  expect(sink.writes.length).toBe(2)
  await rec.close()
  expect(`${rec.flushes} ${rec.records}`).toBe('2 3')
})

it('keeps batches in order when they are flushed back to back', async () => {
  // Many small batches (one record each), flushed without waiting, to a slow sink: the sink gets one write at a time, in
  // order, and what came while it was busy goes in the next write.
  const sink = new MemorySink()
  sink.slowMs = 2
  const rec = new TlogRecorder(sink, { flushBytes: 1 })
  for (let i = 0; i < 50; i++) {
    rec.write(heartbeatFrame(i), T0 + i)
  }
  await rec.flush()
  await rec.close()
  const back = recordsOf(sink.all())
  expect(back.length).toBe(50)
  expect(back.every((r, i) => r.timeUs === T0 + i && r.seq === i)).toBe(true)
  expect(sink.mostBusy).toBe(1)
  expect(sink.writes.length < 50).toBe(true)
})

it('stops at a sink that fails, counts what was lost and throws on close', async () => {
  const sink = new MemorySink()
  sink.failAt = 2
  const rec = new TlogRecorder(sink, { flushBytes: 1 })
  rec.write(heartbeatFrame(0), T0)
  await rec.flush()
  rec.write(heartbeatFrame(1), T0 + 1)
  await rec.flush()
  expect(rec.error !== null).toBe(true)
  rec.write(heartbeatFrame(2), T0 + 2)
  await expect(rec.close()).rejects.toThrow('disk full')
  expect(`${rec.records} ${rec.lost} ${sink.writes.length} ${sink.closed}`).toBe('3 2 1 1')
})

it('counts a frame written after close as lost; close twice is fine', async () => {
  const sink = new MemorySink()
  const rec = new TlogRecorder(sink)
  rec.write(heartbeatFrame(0), T0)
  await rec.close()
  await rec.close()
  rec.write(heartbeatFrame(1), T0 + 1)
  expect(`${rec.isClosed} ${rec.records} ${rec.lost} ${sink.closed} ${recordsOf(sink.all()).length}`).toBe('true 2 1 1 1')
})

/** What a ground station on a tapped link to a simulated vehicle saw and sent. */
interface Traffic {
  /** The vehicle's system id. */
  sysid: number
  /** The frames it received. */
  received: Uint8Array[]
  /** The frames it sent. */
  sent: Uint8Array[]
}

/**
 * Records a link to a simulated vehicle through a tap: the ground station sends five heartbeats, 20 ms apart.
 *
 * @param path where the recording goes
 * @returns what passed
 */
async function recordSimulator(path: string): Promise<Traffic> {
  const rec = await createTlog(path, { flushMs: 20 })
  const ends = MemoryStream.pair()
  const sim = new SimulatedAutopilot(ends[1])
  const gcs = new MavLinkConnection(new TlogTap(ends[0], rec))
  const t: Traffic = { sysid: sim.sysid, received: [], sent: [] }
  gcs.on((r: Received) => {
    t.received.push(r.packet.buffer)
  })
  void gcs.run()
  sim.start(5)

  for (let i = 0; i < 5; i++) {
    // eslint-disable-next-line no-await-in-loop -- one after the other
    await gcs.send(gcsHeartbeat())
    t.sent.push(gcs.protocol.serialize(gcsHeartbeat(), i))
    // eslint-disable-next-line no-await-in-loop -- 20 ms apart
    await delay(20)
  }
  sim.stop()
  await delay(10)
  gcs.close()
  await rec.close()

  return t
}

/**
 * Whether two lists of frames are the same.
 *
 * @param a one
 * @param b the other
 * @returns true when they are
 */
function sameFrames(a: Uint8Array[], b: Uint8Array[]): boolean {
  return a.length === b.length && a.every((f, i) => same(f, b[i]))
}

it('records what a SimulatedAutopilot sends and what the ground station sends, as they were', async () => {
  const path = temp('sim')
  const t = await recordSimulator(path)
  const file = await openTlog(path)
  const fromVehicle: Uint8Array[] = []
  const fromGcs: Uint8Array[] = []
  const times: number[] = []
  for (let i = 0; i < file.count; i++) {
    // eslint-disable-next-line no-await-in-loop -- one record after the other
    const e = await file.entry(i)
    times.push(e.timeUs);
    (e.frame[5] === t.sysid ? fromVehicle : fromGcs).push(e.frame)
  }
  await file.close()
  expect(t.received.length >= 10).toBe(true)
  expect(sameFrames(fromVehicle, t.received)).toBe(true)
  expect(sameFrames(fromGcs, t.sent)).toBe(true)
  expect(times.every((time, i) => i === 0 || time >= times[i - 1]!)).toBe(true)
  expect(file.report.cutEnd).toBe(false)
  expect(file.report.bytesSkipped).toBe(0)
})

it('records only what it receives with sent: false, a split frame once', async () => {
  // `sent: false`, a frame split over many reads, and `attach`: each records what was received, once.
  const sink = new MemorySink()
  const rec = new TlogRecorder(sink)
  const ends = MemoryStream.pair()
  const tap = new TlogTap(ends[0], rec, { sent: false })
  const frame = heartbeatFrame(3)
  for (let i = 0; i < frame.length; i++) {
    // eslint-disable-next-line no-await-in-loop -- one byte after the other
    await ends[1].write(frame.slice(i, i + 1))
  }

  for (let i = 0; i < frame.length; i++) {
    // eslint-disable-next-line no-await-in-loop -- one read after the other
    await tap.read()
  }
  await tap.write(heartbeatFrame(4))
  await rec.close()
  const back = recordsOf(sink.all())
  expect(back.length).toBe(1)
  expect(same(back[0]!.frame, frame)).toBe(true)
  tap.close()
})

it('records what a connection receives until detached', async () => {
  const sink = new MemorySink()
  const rec = new TlogRecorder(sink)
  const ends = MemoryStream.pair()
  const sim = new SimulatedAutopilot(ends[1])
  const gcs = new MavLinkConnection(ends[0])
  const seen = { n: 0 }
  gcs.on(() => {
    seen.n += 1
  })
  const detach = rec.attach(gcs)
  void gcs.run()
  sim.start(5)
  await delay(40)
  detach()
  const atDetach = seen.n
  await delay(30)
  sim.stop()
  gcs.close()
  await rec.close()
  const back = recordsOf(sink.all())
  expect(atDetach > 0).toBe(true)
  expect(back.length).toBe(atDetach)
  expect(seen.n > atDetach).toBe(true)
})
