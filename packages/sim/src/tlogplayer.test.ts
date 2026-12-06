// Reading a recording back: MAVProxy's capture (packages/mavlink/fixtures/mavproxy.tlog) goes through `TlogFile` and
// `TlogRecorder` byte for byte; a file cut anywhere in a record reads up to the last whole one, and a length that is wrong
// ends the file there (at its end) or costs only that record (in the middle); `seek` and `duration` are on the playback
// time line, which never goes back; and `TlogPlayer` gives the records with their timing at 1x, 2x and 0.5x, follows a
// change of speed or position while it plays, stops when aborted, and replays a recording of a `SimulatedAutopilot` to a
// connection.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, expect, it } from 'vitest'
import {
  Attitude, Heartbeat, MavLinkConnection, MavType, MemoryStream, type Received, type TlogEntry, type TlogFile, TlogPlayer,
  TlogTap, TlogWriter, delay,
} from '@flight-deck/mavlink'
import { createTlog, openTlog } from '@flight-deck/transports'
import { SimulatedAutopilot } from './simulator'

const FIXTURE = fileURLToPath(new URL('../../mavlink/fixtures/mavproxy.tlog', import.meta.url))

/** 2026-11-12 in microseconds since 1970. */
const T0 = 1794500000000000
/** A millisecond, in microseconds. */
const MS = 1000

const dir = { path: '' }

beforeAll(async () => {
  dir.path = await mkdtemp(join(tmpdir(), 'flight-deck-tlogplayer-'))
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

/**
 * A quadrotor's heartbeat.
 *
 * @returns the message
 */
function heartbeat(): Heartbeat {
  const h = new Heartbeat()
  h.type = MavType.QUADROTOR
  h.mavlinkVersion = 3

  return h
}

/**
 * A recording of heartbeats at `times` (microseconds after T0).
 *
 * @param times the times
 * @returns the bytes
 */
function heartbeatsAt(times: number[]): Uint8Array {
  const w = new TlogWriter()
  times.forEach((t, i) => w.addMessage(T0 + t, heartbeat(), i))

  return w.bytes()
}

/**
 * A file of heartbeats at `times` (microseconds after T0), opened; the caller closes it.
 *
 * @param path where
 * @param times the times
 * @returns the file
 */
async function fileAt(path: string, times: number[]): Promise<TlogFile> {
  await writeFile(path, heartbeatsAt(times))

  return openTlog(path)
}

/**
 * Every entry of `file` from where it is.
 *
 * @param file the file
 * @returns the entries
 */
async function rest(file: TlogFile): Promise<TlogEntry[]> {
  const out: TlogEntry[] = []
  // eslint-disable-next-line no-await-in-loop -- one record after the other
  for (let e = await file.next(); e !== null; e = await file.next()) {
    out.push(e)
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
  return Buffer.from(a).equals(b)
}

it('round-trips MAVProxy\'s capture byte for byte through TlogRecorder', async () => {
  const original = await readFile(FIXTURE)
  const file = await openTlog(FIXTURE)
  const path = temp('roundtrip')
  // Small batches, so that more than one write makes the file.
  const rec = await createTlog(path, { flushBytes: 4096 })
  const entries = await rest(file)
  for (const e of entries) {
    rec.write(e.frame, e.timeUs)
  }
  await rec.close()
  await file.close()
  const copy = await readFile(path)
  expect(entries.length).toBe(2480)
  expect(file.count).toBe(2480)
  // `write` never waits: what comes while a batch is being written goes in the next one.
  expect(rec.flushes > 1 && rec.lost === 0).toBe(true)
  expect(copy.length).toBe(original.length)
  expect(copy.equals(original)).toBe(true)
})

/**
 * Where each record of a file ends (the byte after its frame).
 *
 * @param path the file
 * @returns the offsets
 */
async function endsOf(path: string): Promise<number[]> {
  const whole = await openTlog(path)
  const ends: number[] = []
  for (let i = 0; i < whole.count; i++) {
    // eslint-disable-next-line no-await-in-loop -- one record after the other
    ends.push(whole.offsetOf(i) + 8 + (await whole.entry(i)).frame.length)
  }
  await whole.close()

  return ends
}

/**
 * Whether the last entry read (if any) is the frame that ends at `end` of the original.
 *
 * @param got the entries
 * @param original the whole file
 * @param end where the last whole record ends
 * @returns true when it is, or there is none
 */
function lastIsWhole(got: TlogEntry[], original: Uint8Array, end: number): boolean {
  const last = got.at(-1)

  return last === undefined || same(last.frame, original.slice(end - last.frame.length, end))
}

/**
 * Whether the file cut at `cut` reads as the records that end at or before the cut, the last as it was, and says it was
 * cut unless the cut is at a boundary.
 *
 * @param path where to write the cut file
 * @param original the whole file
 * @param ends where its records end
 * @param cut where to cut
 * @returns true when it does
 */
async function readsCut(path: string, original: Uint8Array, ends: number[], cut: number): Promise<boolean> {
  await writeFile(path, original.slice(0, cut))
  const file = await openTlog(path)
  // The records that end at or before the cut.
  const whole = ends.filter(e => e <= cut)
  const got = await rest(file)
  await file.close()
  const end = Math.max(-1, ...whole)
  const counted = got.length === whole.length && file.report.cutEnd === (end !== cut) && file.report.bytesSkipped === 0

  return counted && lastIsWhole(got, original, end)
}

it('reads a file cut mid-record up to the last whole record', async () => {
  // The fixture cut in the middle of records (in the timestamp, the header, the payload, the checksum) and at a boundary.
  const original = await readFile(FIXTURE)
  const ends = await endsOf(FIXTURE)
  const path = temp('cut')
  const good: boolean[] = []
  for (const cut of [3, 20, 1000, 50001, 50007, 77777, 105915, ends[1000]!]) {
    // eslint-disable-next-line no-await-in-loop -- one file after the other
    good.push(await readsCut(path, original, ends, cut))
  }
  expect(good.every(Boolean)).toBe(true)
})

/**
 * The entries of a file of four heartbeats 10 ms apart, with one byte changed, and the file (closed).
 *
 * @param at which byte
 * @param value its new value
 * @returns the entries and the file
 */
async function readChanged(at: number, value: number): Promise<{ got: TlogEntry[], file: TlogFile }> {
  const bytes = heartbeatsAt([0, 10 * MS, 20 * MS, 30 * MS])
  bytes[at] = value
  const path = temp('length')
  await writeFile(path, bytes)
  const file = await openTlog(path)
  const got = await rest(file)
  await file.close()

  return { got, file }
}

it('ends at a wrong length at the end, skips only the record with one in the middle', async () => {
  const record = heartbeatsAt([0]).length
  // The last record's length says 255: there is no such frame, the file ends with the third.
  const tail = await readChanged(3 * record + 8 + 1, 255)
  expect(`${tail.got.length} ${tail.file.report.cutEnd} ${tail.got[2]!.timeUs - T0}`).toBe(`3 true ${20 * MS}`)
  // The second record's length is wrong: its CRC cannot hold, so it is skipped (and counted); the others are read.
  const middle = await readChanged(record + 8 + 1, 3)
  expect(middle.got.map(e => (e.timeUs - T0) / MS).join(',')).toBe('0,20,30')
  expect(middle.file.report.bytesSkipped).toBe(record)
  expect(middle.file.report.cutEnd).toBe(false)
})

it('seeks by position and knows its duration', async () => {
  const file = await fileAt(temp('seek'), [0, 100 * MS, 200 * MS, 300 * MS, 400 * MS])
  expect(`${file.count} ${file.duration}`).toBe(`5 ${400 * MS}`)
  expect(file.seek(250 * MS)).toBe(3)
  expect((await file.next())!.positionUs).toBe(300 * MS)
  expect(file.seek(200 * MS)).toBe(2)
  expect((await file.next())!.index).toBe(2)
  expect(file.seek(0)).toBe(0)
  expect((await rest(file)).length).toBe(5)
  expect(file.seek(401 * MS)).toBe(5)
  expect(await file.next()).toBe(null)
  file.seekIndex(4)
  expect((await file.next())!.timeUs).toBe(T0 + 400 * MS)
  await file.close()
})

it('has a playback time line that never goes back', async () => {
  // Jitter (a step back of 5 ms) is no time; a step back of a minute and a jump of an hour start segments that follow at
  // once.
  const file = await fileAt(
    temp('segments'),
    [0, 100 * MS, 95 * MS, 150 * MS, -60000 * MS, -59900 * MS, 3600000 * MS, 3600050 * MS],
  )
  const all = await rest(file)
  await file.close()
  expect(all.map(e => e.positionUs / MS).join(',')).toBe('0,100,100,150,150,250,250,300')
  expect(all.map(e => e.segment).join(',')).toBe('0,0,0,0,1,1,2,2')
  expect(file.duration).toBe(300 * MS)
})

/** A clock that only the player's sleeps move. */
class Virtual {
  /** The time (ms). */
  now = 0
  /** How many sleeps. */
  slept = 0

  /**
   * The clock.
   *
   * @returns the time
   */
  readonly clock = (): number => this.now

  /**
   * A sleep: moves the clock.
   *
   * @param ms how long
   */
  readonly sleep = async (ms: number): Promise<void> => {
    this.now += await Promise.resolve(ms)
    this.slept += 1
  }
}

/**
 * Plays a file at `speed` on a virtual clock.
 *
 * @param file the file
 * @param speed how fast
 * @returns when (ms on that clock) each record came
 */
async function playVirtual(file: TlogFile, speed: number): Promise<string> {
  const v = new Virtual()
  const player = new TlogPlayer(file, { speed, clock: v.clock, sleep: v.sleep })
  const at: number[] = []
  await player.play(() => {
    at.push(Math.trunc(v.now))
  })

  return at.join(',')
}

it('gives records with their timing at 1x, 2x and 0.5x, and from the middle', async () => {
  const file = await fileAt(temp('speeds'), [0, 50 * MS, 100 * MS, 100 * MS, 250 * MS])
  const one = await playVirtual(file, 1.0)
  file.seek(0)
  const two = await playVirtual(file, 2.0)
  file.seek(0)
  const half = await playVirtual(file, 0.5)
  // From the middle: the first record goes at once, the others keep their spacing.
  file.seek(60 * MS)
  const fromMiddle = await playVirtual(file, 1.0)
  await file.close()
  // A record is given at its time or within the millisecond after (sleeps are whole milliseconds).
  expect(one).toBe('0,51,101,101,251')
  expect(two).toBe('0,26,51,51,126')
  expect(half).toBe('0,101,201,201,501')
  expect(fromMiddle).toBe('0,0,151')
})

it('follows a change of speed and a seek while it plays', async () => {
  const file = await fileAt(temp('changes'), [0, 1000 * MS, 2000 * MS, 3000 * MS, 4000 * MS, 5000 * MS])
  const v = new Virtual()
  const player = new TlogPlayer(file, { clock: v.clock, sleep: v.sleep })
  const got: string[] = []
  const changes = new Map<number, () => void>([
    // From here on twice as fast: record 2 is 1000 ms of recording away, 500 ms of clock.
    [1, (): void => void player.setSpeed(2.0)],
    // Jump to the last but one: it is due at once, the last a second (at 2x, half a second) later.
    [2, (): void => void player.seek(4000 * MS)],
  ])
  await player.play((e: TlogEntry) => {
    got.push(`${e.index}@${Math.trunc(v.now)}`)
    changes.get(e.index)?.()
  })
  await file.close()
  expect(got.join(' ')).toBe('0@0 1@1001 2@1501 4@1501 5@2002')
  expect(player.setSpeed(0.0)).toBe(false)
  expect(player.setSpeed(-1.0)).toBe(false)
  expect(player.speed).toBe(2.0)
})

it('keeps time on the real clock', async () => {
  // On the real clock: 300 ms of recording at 2x takes at least 150 ms, and each record comes no earlier than it is due.
  const file = await fileAt(temp('realtime'), [0, 100 * MS, 200 * MS, 300 * MS])
  const player = new TlogPlayer(file, { speed: 2.0 })
  const began = performance.now()
  const late: number[] = []
  await player.play((e: TlogEntry) => {
    late.push(performance.now() - began - e.positionUs / 2000.0)
  })
  const took = performance.now() - began
  await file.close()
  expect(took >= 149.0 && took < 2000.0).toBe(true)
  expect(late.length).toBe(4)
  expect(late.some(l => l < -1.0)).toBe(false)
  expect(player.played).toBe(4)
})

it('stops when aborted, even in a long gap', async () => {
  const file = await fileAt(temp('abort'), [0, 100 * MS, 10000 * MS, 20000 * MS])
  const player = new TlogPlayer(file)
  const ac = new AbortController()
  setTimeout(() => ac.abort(), 150)
  const began = performance.now()
  const n = await player.play(() => undefined, ac.signal)
  const took = performance.now() - began
  await file.close()
  expect(n).toBe(2)
  expect(took < 1000.0).toBe(true)
})

/**
 * Records a SimulatedAutopilot ticking every 5 ms for 120 ms.
 *
 * @param path where
 * @returns the frames the ground station received, as "msgid/seq"
 */
async function recordSimulator(path: string): Promise<string[]> {
  const rec = await createTlog(path)
  const ends = MemoryStream.pair()
  const sim = new SimulatedAutopilot(ends[1])
  const gcs = new MavLinkConnection(new TlogTap(ends[0], rec))
  const live: string[] = []
  gcs.on((r: Received) => {
    live.push(`${r.packet.header.msgid}/${r.packet.header.seq}`)
  })
  void gcs.run()
  sim.start(5)
  await delay(120)
  sim.stop()
  await delay(10)
  gcs.close()
  await rec.close()

  return live
}

/** What a replay gave. */
interface Replay {
  /** The frames the viewer received, as "msgid/seq". */
  replayed: string[]
  /** Of those, ATTITUDEs. */
  attitudes: number
  /** The records played. */
  n: number
  /** How long it took (ms). */
  took: number
}

/**
 * Replays a file to a connection at 4x.
 *
 * @param file the file
 * @returns what the connection got
 */
async function replay(file: TlogFile): Promise<Replay> {
  const pipe = MemoryStream.pair()
  const viewer = new MavLinkConnection(pipe[1])
  const out: Replay = { replayed: [], attitudes: 0, n: 0, took: 0 }
  viewer.on((r: Received) => {
    out.replayed.push(`${r.packet.header.msgid}/${r.packet.header.seq}`)
    out.attitudes += r.message instanceof Attitude ? 1 : 0
  })
  const running = viewer.run()
  const began = performance.now()
  out.n = await new TlogPlayer(file, { speed: 4.0 }).playTo(pipe[0])
  out.took = performance.now() - began
  pipe[0].close()
  await running

  return out
}

it('replays a recording of a SimulatedAutopilot to a connection', async () => {
  // Record a SimulatedAutopilot, then replay the file to a connection at 4x: it decodes the same messages, in order.
  const path = temp('replay')
  const live = await recordSimulator(path)
  const file = await openTlog(path)
  const r = await replay(file)
  const span = file.duration / 1000.0
  await file.close()
  expect(live.length >= 10).toBe(true)
  expect(r.n).toBe(live.length)
  expect(r.replayed.join(' ')).toBe(live.join(' '))
  expect(r.attitudes > 0).toBe(true)
  expect(r.took >= span / 4.0 - 1.0).toBe(true)
})
