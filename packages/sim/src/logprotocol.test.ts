// The MAVLink log protocol, client against the simulated autopilot (which serves it as an ArduPilot does): the list, a
// download that is identical to the log with and without lost packets, resume from a byte offset that does not refetch
// what is held, cancel, erase of all, and the vehicle's own rules (nothing while armed, nothing without the ground
// station's heartbeat).
import { LogData, LogRequestList, MavLinkConnection, MemoryStream, crc32Of, delay } from '@flight-deck/mavlink'
import {
  DfDecoder, type LogInfo, LogProtocolClient, LogProtocolError, type LogProtocolOptions, type LogSink, type Target,
} from '@flight-deck/vehicle'
import { expect, it } from 'vitest'
import { simulatedLog } from './simlogs'
import { SimulatedAutopilot } from './simulator'

const VEHICLE: Target = { system: 1, component: 1 }
const FAST: LogProtocolOptions = { timeoutMs: 300, retries: 2, silenceMs: 40 }
const QUICK: LogProtocolOptions = { timeoutMs: 100, retries: 1, silenceMs: 30 }

/** A ground station and a simulated vehicle. */
interface Rig {
  gcs: MavLinkConnection
  sim: SimulatedAutopilot
}

/**
 * A simulated vehicle that is not started (so it stays disarmed and sends no telemetry) with `count` logs of 400
 * messages.
 *
 * @param count how many logs
 * @returns the ground station and the vehicle
 */
function rig(count = 2): Rig {
  const [gcsEnd, simEnd] = MemoryStream.pair()
  const gcs = new MavLinkConnection(gcsEnd)
  const sim = new SimulatedAutopilot(simEnd)
  void gcs.run()
  void sim.conn.run()

  for (let i = 1; i <= count; i++) {
    sim.addLog(i, simulatedLog(400 * i, i), 1_700_000_000 + i * 3600)
  }

  return { gcs, sim }
}

/** The bytes written, in order. */
class MemorySink implements LogSink {
  bytes = new Uint8Array(0)
  writes = 0

  /**
   * Keeps a chunk.
   *
   * @param chunk the bytes
   * @returns when they are kept
   */
  write(chunk: Uint8Array): Promise<void> {
    const joined = new Uint8Array(this.bytes.length + chunk.length)
    joined.set(this.bytes, 0)
    joined.set(chunk, this.bytes.length)
    this.bytes = joined
    this.writes += 1

    return Promise.resolve()
  }
}

/**
 * A log of the vehicle.
 *
 * @param r the rig
 * @param id the log
 * @returns its bytes
 */
function logOf(r: Rig, id: number): Uint8Array {
  return r.sim.fsFiles.get(`/logs/0000000${id}.BIN`) ?? new Uint8Array(0)
}

/**
 * Whether two byte arrays are the same.
 *
 * @param a one
 * @param b the other
 * @returns true when they are
 */
function same(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i])
}

/**
 * A client of the vehicle.
 *
 * @param r the rig
 * @param options how it works
 * @returns the client
 */
function client(r: Rig, options: LogProtocolOptions = FAST): LogProtocolClient {
  return new LogProtocolClient(r.gcs, VEHICLE, options)
}

/**
 * The code a call fails with, or "".
 *
 * @param work the call
 * @returns the code of the LogProtocolError
 */
async function codeOf(work: Promise<unknown>): Promise<string> {
  try {
    await work
  } catch (error) {
    if (error instanceof LogProtocolError) {
      return error.code
    }
    throw error
  }

  return ''
}

/**
 * The code a download of a whole log fails with, or "".
 *
 * @param c the client
 * @param id the log
 * @param sink where it goes
 * @param size the size the listing gave
 * @returns the code
 */
function downloadFails(c: LogProtocolClient, id: number, sink: LogSink, size: number): Promise<string> {
  return codeOf(c.download(id, sink, { expectedSize: size }))
}

/**
 * A LOG_DATA as a vehicle sends it, whatever it holds.
 *
 * @param id the log
 * @param ofs the offset
 * @param count the count
 * @returns the message
 */
function logData(id: number, ofs: number, count: number): LogData {
  const p = new LogData()
  p.id = id
  p.ofs = ofs
  p.count = count
  p.data = Array.from({ length: 90 }, (_, i) => i + 1)

  return p
}

/**
 * Starts a download of log 1 from a vehicle that says nothing itself, sends what `packets` are, and gives the code it
 * ends with.
 *
 * @param r the rig
 * @param packets what the vehicle sends
 * @param size the size the listing gave
 * @param sink where it goes
 * @returns the code
 */
async function downloadWhileSent(r: Rig, packets: LogData[], size: number, sink: LogSink): Promise<string> {
  r.sim.logs.silent = true
  const code = downloadFails(client(r, { timeoutMs: 400, retries: 1, silenceMs: 60 }), 1, sink, size)
  await delay(40)

  for (const p of packets) {
    // eslint-disable-next-line no-await-in-loop -- one after the other
    await r.sim.conn.send(p)
  }

  return code
}

/**
 * How many messages a DataFlash reader reads in a log, and how many problems it has with it.
 *
 * @param bytes the log
 * @returns the two
 */
function readLog(bytes: Uint8Array): { messages: number, problems: number } {
  const d = new DfDecoder()
  d.push(bytes)
  let messages = 0
  while (d.next() !== null) {
    messages += 1
  }

  return { messages, problems: d.problems.count }
}

it('lists the logs with their sizes and times', async () => {
  const r = rig(3)
  const logs = await client(r).list()

  expect(logs.length).toBe(3)
  expect(logs.map(l => `${l.id}:${l.size}:${l.timeUtc}`).join(' ')).toBe(
    `1:${logOf(r, 1).length}:1700003600 2:${logOf(r, 2).length}:1700007200 3:${logOf(r, 3).length}:1700010800`,
  )
  r.sim.stop()
})

it('lists nothing for a vehicle with no logs (its one entry has id 0)', async () => {
  const r = rig(0)
  const logs = await client(r).list()

  // One LOG_ENTRY with id 0 and no logs, as ArduPilot answers: an empty list.
  expect(logs.length).toBe(0)
  expect(r.sim.logs.sentEntries).toBe(1)
  r.sim.stop()
})

it('lists every log though entries are lost', async () => {
  const r = rig(8)
  r.sim.logs.loss = 40
  const logs = await client(r, { timeoutMs: 300, retries: 15, silenceMs: 40 }).list()

  expect(logs.length).toBe(8)
  expect(logs[7]?.id).toBe(8)
  r.sim.stop()
})

it('downloads a log identical to the log, never verified, in order, with progress', async () => {
  const r = rig(2)
  const sink = new MemorySink()
  const seen: number[] = []
  const log = logOf(r, 2)
  const done = await client(r).download(2, sink, { expectedSize: log.length, progress: bytes => seen.push(bytes) })

  expect(same(sink.bytes, log)).toBe(true)
  expect(done.size).toBe(log.length)
  expect(done.crc).toBe(crc32Of(log))
  // The protocol has no CRC: a download is never verified, and says why.
  expect(done.verified).toBe(false)
  expect(done.crcError.includes('no CRC')).toBe(true)
  expect(done.rounds).toBe(1)
  // Progress only goes forward and ends at the size.
  expect(seen.at(-1)).toBe(log.length)
  expect(seen.every((b, i) => i === 0 || b > seen[i - 1]!)).toBe(true)
  // And what it holds is a log: the DataFlash reader reads every message in it.
  const read = readLog(sink.bytes)
  expect(read.messages > 800).toBe(true)
  expect(read.problems).toBe(0)
  r.sim.stop()
})

it('ends a log whose size is a multiple of 90 where the listing says', async () => {
  const r = rig(1)
  // 90 * 50 bytes: there is no short packet, the transfer just ends (ArduPilot lines 342-344).
  const exact = Uint8Array.from({ length: 4500 }, (_, i) => (i * 7) % 251)
  r.sim.addLog(1, exact)
  const sink = new MemorySink()
  // A silence of 5 s: the end is not waited for (the size says where it is), so the download does not take it.
  const done = await client(r, { timeoutMs: 1000, retries: 2, silenceMs: 5000 }).download(1, sink, { expectedSize: 4500 })

  expect(same(sink.bytes, exact)).toBe(true)
  expect(done.size).toBe(4500)
  expect(done.elapsedMs < 2000).toBe(true)
  r.sim.stop()
})

it('fills the gaps that lost packets leave and gives identical bytes', async () => {
  const r = rig(2)
  r.sim.logs.loss = 15
  const sink = new MemorySink()
  const done = await client(r, { timeoutMs: 400, retries: 12, silenceMs: 40 })
    .download(2, sink, { expectedSize: logOf(r, 2).length })

  expect(same(sink.bytes, logOf(r, 2))).toBe(true)
  expect(done.rounds > 1).toBe(true)
  expect(done.crc).toBe(crc32Of(logOf(r, 2)))
  r.sim.stop()
})

it('asks again from the packet that was missing, not from the start', async () => {
  const r = rig(2)
  r.sim.logs.dropOnce = 90 * 30
  const sink = new MemorySink()
  const done = await client(r).download(2, sink, { expectedSize: logOf(r, 2).length })

  expect(same(sink.bytes, logOf(r, 2))).toBe(true)
  expect(done.rounds).toBe(2)
  // The second request began at the packet that was missing, not at the start.
  expect(r.sim.logs.log.filter(l => l.startsWith('data')).map(l => l.split(' ')[2]).join(',')).toBe(`ofs=0,ofs=${90 * 30}`)
  r.sim.stop()
})

it('goes on where a transfer stalls', async () => {
  const r = rig(2)
  r.sim.logs.stallAfter = 25
  const sink = new MemorySink()
  const done = await client(r, { timeoutMs: 400, retries: 5, silenceMs: 40 })
    .download(2, sink, { expectedSize: logOf(r, 2).length })

  expect(same(sink.bytes, logOf(r, 2))).toBe(true)
  expect(done.rounds > 3).toBe(true)
  r.sim.stop()
})

it('resumes from a byte offset and does not refetch what it holds', async () => {
  const r = rig(2)
  const whole = logOf(r, 2)
  const held = 90 * 40 + 17
  const sink = new MemorySink()
  sink.bytes = whole.slice(0, held)
  const crcAtStart = crc32Of(sink.bytes)
  const done = await client(r).download(2, sink, { startAt: held, crcAtStart, expectedSize: whole.length })

  expect(same(sink.bytes, whole)).toBe(true)
  expect(done.resumedFrom).toBe(held)
  expect(done.crc).toBe(crc32Of(whole))
  // It asked for the log from the offset on, once, and the vehicle sent only what was missing.
  expect(r.sim.logs.log.find(l => l.startsWith('data'))).toBe(`data id=2 ofs=${held} count=${whole.length - held}`)
  // (Pikoc divides integers; the count of packets is whole)
  const expected = Math.floor((whole.length - held + 89) / 90)
  expect(r.sim.logs.sentData).toBe(expected)
  r.sim.stop()
})

it('keeps what came in order on a cancel, and the next download goes on from it', async () => {
  const r = rig(2)
  r.sim.logs.perPump = 5
  r.sim.logs.pumpMs = 10
  const stop = new AbortController()
  const sink = new MemorySink()
  const first = client(r, { timeoutMs: 400, retries: 2, silenceMs: 40, signal: stop.signal })
  const run = first.download(2, sink, {
    expectedSize: logOf(r, 2).length,
    progress: bytes => {
      if (bytes > 2000) {
        stop.abort()
      }
    },
  })

  expect(await codeOf(run)).toBe('LOG_ABORTED')
  // What is held is a prefix of the log: whole packets, in order.
  expect(sink.bytes.length >= 2000).toBe(true)
  expect(same(sink.bytes, logOf(r, 2).slice(0, sink.bytes.length))).toBe(true)
  // A second download goes on from it, and the vehicle was told to stop (it takes the next request).
  r.sim.logs.perPump = 40
  const held = sink.bytes.length
  const resume = { startAt: held, crcAtStart: crc32Of(sink.bytes), expectedSize: logOf(r, 2).length }
  const done = await client(r).download(2, sink, resume)
  expect(same(sink.bytes, logOf(r, 2))).toBe(true)
  expect(done.resumedFrom).toBe(held)
  r.sim.stop()
})

it('refuses a log of another size than expected', async () => {
  const r = rig(1)
  const sink = new MemorySink()
  const code = await downloadFails(client(r), 1, sink, logOf(r, 1).length + 500)

  expect(code).toBe('LOG_SIZE')
  r.sim.stop()
})

it('gets nothing for a log that is not there, and says timeout', async () => {
  const r = rig(1)
  const sink = new MemorySink()
  const code = await downloadFails(client(r, QUICK), 9, sink, 1000)

  expect(code).toBe('LOG_TIMEOUT')
  expect(sink.bytes.length).toBe(0)
  expect(r.sim.logs.sentData).toBe(0)
  r.sim.stop()
})

it('gets nothing while the vehicle is armed (it ignores every request)', async () => {
  const r = rig(2)
  // The simulated vehicle arms at its third tick.
  r.sim.ticks = 3
  const code = await codeOf(client(r, QUICK).list())
  expect(code).toBe('LOG_TIMEOUT')
  expect(r.sim.logs.sentEntries).toBe(0)
  const sink = new MemorySink()
  const data = await downloadFails(client(r, QUICK), 1, sink, logOf(r, 1).length)
  expect(data).toBe('LOG_TIMEOUT')
  expect(r.sim.logs.sentData).toBe(0)
  r.sim.stop()
})

it('is not answered without the ground station\'s heartbeat, and sends one', async () => {
  const r = rig(2)
  // A request by hand, with no heartbeat before it: ArduPilot waits for one (3 s).
  const m = new LogRequestList()
  m.targetSystem = 1
  m.targetComponent = 1
  m.end = 0xFFFF
  await r.gcs.send(m)
  await delay(100)
  expect(r.sim.logs.sentEntries).toBe(0)
  // The client sends its heartbeat first, and is answered.
  expect((await client(r).list()).length).toBe(2)
  r.sim.stop()
})

it('erases all the logs and says how many are left', async () => {
  const r = rig(3)
  const left = await client(r, { timeoutMs: 200, retries: 2, silenceMs: 40 }).erase()

  expect(left).toBe(0)
  expect(r.sim.logs.paths().length).toBe(0)
  r.sim.stop()
})

it('leaves the logs and says so when the erase is ignored while armed', async () => {
  const r = rig(3)
  r.sim.ticks = 3
  const code = await codeOf(client(r, QUICK).erase())

  // The vehicle answers nothing while armed (not even a list): the logs are all still there.
  expect(code).toBe('LOG_TIMEOUT')
  expect(r.sim.logs.paths().length).toBe(3)
  r.sim.stop()
})

it('refuses a LOG_DATA of more than 90 bytes', async () => {
  const r = rig(1)
  const sink = new MemorySink()
  const code = await downloadWhileSent(r, [logData(1, 0, 255)], 4000, sink)

  expect(code).toBe('LOG_PROTOCOL')
  expect(sink.bytes.length).toBe(0)
  r.sim.stop()
})

it('refuses a LOG_DATA outside what was asked for', async () => {
  const r = rig(1)
  const sink = new MemorySink()
  const code = await downloadWhileSent(r, [logData(1, 2_147_483_648, 90)], 4000, sink)

  expect(code).toBe('LOG_PROTOCOL')
  expect(sink.bytes.length).toBe(0)
  const past = new MemorySink()
  expect(await downloadWhileSent(r, [logData(1, 3990, 90)], 4000, past)).toBe('LOG_PROTOCOL')
  r.sim.stop()
})

it('drops duplicates and what is far ahead, keeping no more than a window', async () => {
  const r = rig(1)
  const sink = new MemorySink()
  // The first packet over and over (once it is in order it is below the front, and dropped), and a thousand far ahead.
  const packets = [
    ...Array.from({ length: 500 }, () => logData(1, 0, 90)),
    ...Array.from({ length: 1000 }, (_, i) => logData(1, 5_000_000 + i * 90, 90)),
  ]
  // No size: nothing says where the log ends, so what is far ahead is dropped, not kept and not an error.
  const code = await downloadWhileSent(r, packets, -1, sink)

  expect(code).toBe('LOG_TIMEOUT')
  expect(sink.bytes.length).toBe(90)
  expect(sink.writes).toBe(1)
  r.sim.stop()
})

it('refuses an offset or a size past 32 bits', async () => {
  const r = rig(1)
  const c = client(r)
  const sink = new MemorySink()
  expect(await codeOf(c.download(1, sink, { startAt: 4_294_967_296 }))).toBe('LOG_RANGE')
  expect(await downloadFails(c, 1, sink, 4_294_967_296)).toBe('LOG_RANGE')
  expect(r.sim.logs.log.length).toBe(0)
  r.sim.stop()
})

it('sends no LOG_ERASE when the check says no, and gives it the list', async () => {
  const r = rig(3)
  const seen = { count: 0 }
  const code = await codeOf(client(r).erase((logs: LogInfo[]) => {
    seen.count = logs.length

    return true
  }))

  expect(code).toBe('LOG_VETOED')
  expect(seen.count).toBe(3)
  expect(r.sim.logs.paths().length).toBe(3)
  const left = await client(r).erase(() => false)
  expect(left).toBe(0)
  r.sim.stop()
})

it('does not catch a corrupt link: no CRC, so never verified', async () => {
  const r = rig(1)
  r.sim.logs.corrupt = true
  const sink = new MemorySink()
  const done = await client(r).download(1, sink, { expectedSize: logOf(r, 1).length })

  // Same size, other bytes: the protocol has no CRC, so it cannot know. That is why `verified` is false, always.
  expect(done.size).toBe(logOf(r, 1).length)
  expect(same(sink.bytes, logOf(r, 1))).toBe(false)
  expect(done.verified).toBe(false)
  r.sim.stop()
})
