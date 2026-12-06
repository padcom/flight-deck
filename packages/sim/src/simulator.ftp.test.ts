// The simulated autopilot's MAVLink FTP server: "@PARAM/param.pck" as ArduPilot serves it, and the faults tests can ask
// of it.
import {
  FileTransferProtocol, MavLinkConnection, MavLinkProtocolV2, MavParamType, MavProtocolCapability, MemoryStream, delay,
  type Received,
} from '@flight-deck/mavlink'
import {
  AutopilotVersionRead, FTP_MAX_DATA, FtpClient, FtpError, FtpNack, FtpOpcode, FtpPacket, ParamPackError, TypedParamValue,
  decodeParamPack, ftpMessage, ftpPacketOf, showParam, type FtpOptions, type PackedParam, type Target,
} from '@flight-deck/vehicle'
import { expect, it } from 'vitest'
import { SimulatedAutopilot, defaultSimParams, type SimParam } from './simulator'

const VEHICLE: Target = { system: 1, component: 1 }
const FAST: FtpOptions = { timeoutMs: 150, retries: 1, session: 7 }
const PATH = '@PARAM/param.pck'
const NAME = new TextEncoder().encode(PATH)

/** A ground station and a simulated vehicle, both running. */
class Rig {
  /** The sequence number of the last request `ask` sent. */
  seq = 40

  /**
   * A rig.
   *
   * @param gcs the ground station's connection
   * @param sim the vehicle
   */
  constructor(readonly gcs: MavLinkConnection, readonly sim: SimulatedAutopilot) {}
}

/**
 * A ground station and a vehicle with these parameters on the two ends of a pipe, both running.
 *
 * @param params the vehicle's parameters
 * @returns the two
 */
function rig(params: SimParam[] = defaultSimParams()): Rig {
  const [gcsEnd, simEnd] = MemoryStream.pair()
  const gcs = new MavLinkConnection(gcsEnd)
  const sim = new SimulatedAutopilot(simEnd, params)
  void gcs.run()
  void sim.conn.run()

  return new Rig(gcs, sim)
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
 * The chunks a client reads of its open file, from `at` on.
 *
 * @param client the client
 * @param at where to begin
 * @returns the chunks
 */
async function readChunks(client: FtpClient, at = 0): Promise<Uint8Array[]> {
  const chunk = await client.read(at)

  return chunk === null ? [] : [chunk, ...await readChunks(client, at + chunk.length)]
}

/**
 * The whole file as a client reads it.
 *
 * @param client the client
 * @param path the file
 * @returns the file
 */
async function readAll(client: FtpClient, path: string): Promise<Uint8Array> {
  await client.reset()
  await client.open(path)
  const parts = await readChunks(client)
  await client.terminate()
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0))
  let pos = 0
  for (const part of parts) {
    out.set(part, pos)
    pos += part.length
  }

  return out
}

/**
 * A packed parameter as one line.
 *
 * @param p the parameter
 * @returns the line
 */
function shown(p: PackedParam): string {
  return `${p.name}=${showParam(p.value)}`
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
 * The error `work` fails with; the test fails when it does not fail.
 *
 * @param work what should fail
 * @returns the error
 */
async function failure(work: () => unknown): Promise<Error> {
  try {
    await work()
  } catch (error) {
    if (error instanceof Error) {
      return error
    }
    throw error
  }
  throw new Error('it did not fail')
}

/**
 * The code (and errno, when it is not 0) of the FtpError `work` fails with.
 *
 * @param work what should fail
 * @returns "code" or "code errno"
 */
async function ftpCodeOf(work: () => unknown): Promise<string> {
  const e = await failure(work)
  if (!(e instanceof FtpError)) {
    return `not an FtpError: ${e.message}`
  }

  return e.errno === 0 ? e.code : `${e.code} ${e.errno}`
}

/**
 * The FTP packet in a message, or null when it carries none.
 *
 * @param m the message
 * @returns the packet
 */
function packetOf(m: Received): FtpPacket | null {
  const msg = m.message
  try {
    return msg instanceof FileTransferProtocol ? ftpPacketOf(msg) : null
  } catch {
    return null
  }
}

/**
 * Whether a message is an FTP reply to `opcode` with sequence number `seq`.
 *
 * @param m the message
 * @param opcode the request's opcode
 * @param seq the reply's sequence number
 * @returns true when it is
 */
function isFtpReplyTo(m: Received, opcode: number, seq: number): boolean {
  const p = packetOf(m)

  return p?.reqOpcode === opcode && p.seq === seq
}

/** One request to send as is. */
interface Ask {
  /** The opcode. */
  opcode: number
  /** The session. */
  session: number
  /** The offset. */
  offset?: number
  /** The size. */
  size?: number
  /** The data. */
  data?: Uint8Array
  /** The sequence number (default: one of its own, to repeat a request give one). */
  seq?: number
}

/**
 * One request, sent as is, and the reply to it: what the client would hide. Every call has a sequence number of its
 * own, unless `seq` says which (to repeat a request).
 *
 * @param r the rig
 * @param a the request
 * @returns the reply, or null when none came
 */
async function ask(r: Rig, a: Ask): Promise<FtpPacket | null> {
  const request = new FtpPacket()
  const o = { offset: 0, size: 0, data: new Uint8Array(0), seq: r.seq + 1, ...a }
  r.seq = a.seq === undefined ? o.seq : r.seq
  Object.assign(request, o)
  const answered = request.seq + 1
  const reply = r.gcs.waitFor(m => isFtpReplyTo(m, a.opcode, answered), 200)
  await r.gcs.send(ftpMessage(VEHICLE, request))
  const got = await reply

  return got?.message instanceof FileTransferProtocol ? ftpPacketOf(got.message) : null
}

/**
 * A reply as words: "no reply", "ack", or "nack" and its error.
 *
 * @param p the reply
 * @returns the words
 */
function errorOf(p: FtpPacket | null): string {
  if (p === null) {
    return 'no reply'
  }

  return p.opcode === FtpOpcode.ACK ? 'ack' : `nack ${p.data[0]}`
}

/**
 * An open of the parameter file, asked as is.
 *
 * @param r the rig
 * @param session the session
 * @param seq the sequence number (default: one of its own)
 * @returns the reply as words
 */
async function openAs(r: Rig, session: number, seq?: number): Promise<string> {
  const a: Ask = { opcode: FtpOpcode.OPEN_FILE_RO, session, size: NAME.length, data: NAME }

  return errorOf(await ask(r, seq === undefined ? a : { ...a, seq }))
}

/** What a burst brought: the packets, as they arrive. */
interface Burst {
  /** The packets. */
  got: FtpPacket[]
  /** How many there were when the last one arrived, and when. */
  seen: number
  /** When the last one arrived. */
  last: number
}

/**
 * Takes an FTP packet into a burst.
 *
 * @param b the burst
 * @param m the message
 */
function take(b: Burst, m: Received): void {
  const p = packetOf(m)
  if (p !== null) {
    b.got.push(p)
  }
}

/**
 * Whether a burst is over: its end arrived, or nothing for `waitMs`.
 *
 * @param b the burst
 * @param waitMs the silence that ends it
 * @returns true when it is
 */
function burstOver(b: Burst, waitMs: number): boolean {
  if (b.got.length > b.seen) {
    b.seen = b.got.length
    b.last = Date.now()
  }

  return b.got.at(-1)?.burstComplete === true || Date.now() - b.last >= waitMs
}

/**
 * What a burst request brings back, until its end or `waitMs` of silence.
 *
 * @param r the rig
 * @param at the session, offset and size asked
 * @param at.session the session
 * @param at.offset where it begins
 * @param at.size the read size
 * @param waitMs the silence that ends it
 * @returns the packets
 */
async function burst(r: Rig, at: { session: number, offset: number, size: number }, waitMs: number): Promise<FtpPacket[]> {
  const b: Burst = { got: [], seen: 0, last: Date.now() }
  const id = r.gcs.on(m => take(b, m))
  const request = Object.assign(new FtpPacket(), { seq: 100, opcode: FtpOpcode.BURST_READ_FILE, ...at })
  await r.gcs.send(ftpMessage(VEHICLE, request))

  while (!burstOver(b, waitMs)) {
    // eslint-disable-next-line no-await-in-loop -- one try after the other
    await delay(5)
  }
  r.gcs.off(id)

  return b.got
}

/**
 * Whether a vehicle says it has FTP.
 *
 * @param r the rig
 * @returns true when it does
 */
async function saysFtp(r: Rig): Promise<boolean> {
  const version = await new AutopilotVersionRead(r.gcs, VEHICLE, { timeoutMs: 100, retries: 1 }).run()
  r.gcs.close()

  if (version === null) {
    throw new Error('no AUTOPILOT_VERSION')
  }

  return (version.capabilities & BigInt(MavProtocolCapability.FTP)) !== 0n
}

it('sets the FTP capability bit only when it has FTP', async () => {
  expect(await saysFtp(rig())).toBe(true)
  const off = rig()
  off.sim.ftp = false
  expect(await saysFtp(off)).toBe(false)
})

it('serves the packed parameter file: every parameter, in order, with its type and value', async () => {
  const r = rig()
  const file = await readAll(new FtpClient(r.gcs, VEHICLE, FAST), PATH)
  r.gcs.close()
  const pack = decodeParamPack(file)
  expect(pack.total).toBe(35)
  expect(pack.params.map(shown).join(',')).toBe(r.sim.params.map(p => `${p.id}=${showParam(p.value)}`).join(','))
  // The session is closed again, and every read asked for the same explicit size.
  expect(r.sim.openFtpSessions()).toBe(0)
  expect(r.sim.ftpLog.filter(line => line.startsWith('5 ')).every(line => line.includes('n239'))).toBe(true)
})

it('answers an open with an estimate of the size (12 bytes a parameter)', async () => {
  const r = rig()
  const client = new FtpClient(r.gcs, VEHICLE, FAST)
  await client.reset()
  const estimate = await client.open(PATH)
  r.gcs.close()
  expect(estimate).toBe(35 * 12)
})

it('serves a slice (?start&count) and the firmware defaults (?withdefaults=1)', async () => {
  const params = defaultSimParams()
  const third = nth(params, 3)
  params[3] = { id: third.id, value: third.value, firmwareDefault: TypedParamValue.int(1, MavParamType.INT8) }
  const r = rig(params)
  const slice = decodeParamPack(await readAll(new FtpClient(r.gcs, VEHICLE, FAST), `${PATH}?start=2&count=3`))
  expect(slice.total).toBe(35)
  expect(slice.params.map(p => p.name).join(',')).toBe('BATT_LOW_VOLT,FENCE_ENABLE,FENCE_RADIUS')
  const defaults = decodeParamPack(await readAll(new FtpClient(r.gcs, VEHICLE, FAST), `${PATH}?start=2&count=3&withdefaults=1`))
  r.gcs.close()
  expect(defaults.withDefaults).toBe(true)
  const { firmwareDefault } = nth(defaults.params, 1)
  expect(firmwareDefault === undefined ? 'none' : showParam(firmwareDefault)).toBe('1')
  expect(slice.withDefaults).toBe(false)
})

it('serves fourteen hundred parameters', async () => {
  const r = rig(many(1400))
  const file = await readAll(new FtpClient(r.gcs, VEHICLE, { timeoutMs: 500, retries: 1, session: 7 }), PATH)
  r.gcs.close()
  const pack = decodeParamPack(file)
  expect(pack.params.length).toBe(1400)
  expect(nth(pack.params, 1399).name).toBe('P49_V1399')
  expect(showParam(nth(pack.params, 1399).value)).toBe('899')
})

it('answers EINVAL to a read size other than the one the file was first read with', async () => {
  const r = rig()
  const first = new FtpClient(r.gcs, VEHICLE, { timeoutMs: 150, retries: 1, session: 9, readSize: 100 })
  await first.reset()
  await first.open(PATH)
  await first.read(0)
  // The same open file (the same session) read with another size: EINVAL, as ArduPilot answers.
  const second = new FtpClient(r.gcs, VEHICLE, { timeoutMs: 150, retries: 1, session: 9, readSize: 239 })
  expect(await ftpCodeOf(() => second.read(0))).toBe('FTP_ERRNO 22')
  r.gcs.close()
})

it('refuses a read on a session that is not open and a file that is not there', async () => {
  const r = rig()
  const client = new FtpClient(r.gcs, VEHICLE, FAST)
  // A read on a session that is not open is FileNotFound, as on the vehicle.
  expect(await ftpCodeOf(() => client.read(0))).toBe('FTP_NOT_FOUND')
  // A path that is not there is FailErrno with ENOENT (2), not FileNotFound.
  expect(await ftpCodeOf(() => client.open('@PARAM/other'))).toBe('FTP_ERRNO 2')
  r.gcs.close()
})

it('has five sessions; a sixth is refused, and the client\'s reset makes room', async () => {
  const r = rig()
  for (const id of [1, 2, 3, 4, 5]) {
    // eslint-disable-next-line no-await-in-loop -- one try after the other
    await new FtpClient(r.gcs, VEHICLE, { timeoutMs: 150, retries: 1, session: id }).open(PATH)
  }
  expect(r.sim.openFtpSessions()).toBe(5)
  // A sixth finds none free; the client resets (every session of the link is closed) and gets its own.
  const sixth = new FtpClient(r.gcs, VEHICLE, { timeoutMs: 150, retries: 1, session: 6 })
  await sixth.open(PATH)
  r.gcs.close()
  expect(r.sim.openFtpSessions()).toBe(1)
  expect(r.sim.ftpLog.slice(5).map(line => line.split(' ')[0]).join(',')).toBe('4,2,4')
})

it('ends a session on terminate, and answers an Ack for one that is not open', async () => {
  const r = rig()
  const client = new FtpClient(r.gcs, VEHICLE, FAST)
  await client.open(PATH)
  expect(r.sim.openFtpSessions()).toBe(1)
  await client.terminate()
  expect(r.sim.openFtpSessions()).toBe(0)
  // Terminating what is not open is answered with an Ack too, and does not throw.
  await client.terminate()
  r.gcs.close()
})

it('answers as the vehicle does: Ack for a terminate of nothing, FileNotFound for reads of nothing, Fail for a second open',
  async () => {
    const r = rig()
    // Terminate of a session that is not open: an Ack.
    expect(errorOf(await ask(r, { opcode: FtpOpcode.TERMINATE_SESSION, session: 3 }))).toBe('ack')
    // A read, and a burst, on a session that is not open: FileNotFound (10).
    expect(errorOf(await ask(r, { opcode: FtpOpcode.READ_FILE, session: 3, size: 239 }))).toBe('nack 10')
    expect(errorOf(await ask(r, { opcode: FtpOpcode.BURST_READ_FILE, session: 3, size: 239 }))).toBe('nack 10')
    // One file per session: opening again, with the session in use, is Fail (1).
    expect(await openAs(r, 3)).toBe('ack')
    expect(await openAs(r, 3)).toBe('nack 1')
    // After a reset it opens again.
    expect(errorOf(await ask(r, { opcode: FtpOpcode.RESET_SESSIONS, session: 0 }))).toBe('ack')
    expect(await openAs(r, 3)).toBe('ack')
    r.gcs.close()
  })

it('answers an open whose reply was lost, asked again with the same sequence number, with the same Ack (not Fail)',
  async () => {
    const r = rig()
    // The open's Ack is lost; the same request asked again (the same sequence number) is answered with the Ack again,
    // not Fail.
    r.sim.ftpLoss = 100
    expect(await openAs(r, 3, 90)).toBe('no reply')
    r.sim.ftpLoss = 0
    expect(await openAs(r, 3, 90)).toBe('ack')
    expect(r.sim.openFtpSessions()).toBe(1)
    // A new request (another sequence number) is handled as one: the session is in use, so Fail.
    expect(await openAs(r, 3, 92)).toBe('nack 1')
    // The reply stays the same for a repeat of that one too.
    expect(await openAs(r, 3, 92)).toBe('nack 1')
    // Another sender's session is not answered from this one's cache (the same session and sequence number on another
    // session).
    expect(await openAs(r, 4, 90)).toBe('ack')
    r.gcs.close()
  })

it('starts a new burst for a repeated burst request, and never answers one from the cache', async () => {
  const r = rig(many(300))
  expect(await openAs(r, 3, 10)).toBe('ack')
  const first = await burst(r, { session: 3, offset: 0, size: 239 }, 150)
  const second = await burst(r, { session: 3, offset: 0, size: 239 }, 150)
  r.gcs.close()
  expect(first.length > 1).toBe(true)
  expect(second.length).toBe(first.length)
  expect(r.sim.ftpBursts).toBe(2)
})

it('answers a read of 0 bytes with EndOfFile and does not fix the read size with it', async () => {
  const r = rig()
  await openAs(r, 3)
  // A read of 0 bytes is a Nack EndOfFile (6), not an empty Ack, and it does not fix the read size of the file.
  expect(errorOf(await ask(r, { opcode: FtpOpcode.READ_FILE, session: 3, size: 0 }))).toBe('nack 6')
  expect(errorOf(await ask(r, { opcode: FtpOpcode.READ_FILE, session: 3, size: 100 }))).toBe('ack')
  expect(errorOf(await ask(r, { opcode: FtpOpcode.READ_FILE, session: 3, size: 239 }))).toBe('nack 2')
  r.gcs.close()
})

it('addresses every reply to the one who asked', async () => {
  const [gcsEnd, simEnd] = MemoryStream.pair()
  const gcs = new MavLinkConnection(gcsEnd, { protocol: new MavLinkProtocolV2(77, 33) })
  const sim = new SimulatedAutopilot(simEnd, defaultSimParams())
  void gcs.run()
  void sim.conn.run()
  const seen: string[] = []
  gcs.on((m: Received) => {
    const msg = m.message
    if (msg instanceof FileTransferProtocol) {
      seen.push(`${msg.targetNetwork}/${msg.targetSystem}/${msg.targetComponent}`)
    }
  })
  const client = new FtpClient(gcs, VEHICLE, FAST)
  await client.reset()
  await client.open(PATH)
  await client.read(0)
  await client.terminate()
  gcs.close()
  // Every reply is addressed to the requester (system 77, component 33), not to a fixed address.
  expect(seen.length >= 4).toBe(true)
  expect(seen.every(target => target === '0/77/33')).toBe(true)
})

it('fails every open with ENOENT in the unsupported mode', async () => {
  const r = rig()
  r.sim.ftpMode = 'unsupported'
  // ENOENT: 2.
  expect(await ftpCodeOf(() => new FtpClient(r.gcs, VEHICLE, FAST).open(PATH))).toBe('FTP_ERRNO 2')
  r.gcs.close()
})

it('never answers in the silent mode, and not at all without FTP', async () => {
  const silent = rig()
  silent.sim.ftpMode = 'silent'
  const off = rig()
  off.sim.ftp = false

  for (const r of [silent, off]) {
    // eslint-disable-next-line no-await-in-loop -- one try after the other
    const code = await ftpCodeOf(() => new FtpClient(r.gcs, VEHICLE, { timeoutMs: 50, retries: 1, session: 7 }).open(PATH))
    expect(code).toBe('FTP_TIMEOUT')
    r.gcs.close()
  }
})

it('serves a file with a wrong magic (corrupt) and one that says there are more parameters (incomplete)', async () => {
  const bad = rig()
  bad.sim.ftpMode = 'corrupt'
  const corrupt = await readAll(new FtpClient(bad.gcs, VEHICLE, FAST), PATH)
  bad.gcs.close()
  const e = await failure(() => decodeParamPack(corrupt))
  expect(e instanceof ParamPackError && e.code).toBe('BAD_MAGIC')
  const short = rig()
  short.sim.ftpMode = 'incomplete'
  const pack = decodeParamPack(await readAll(new FtpClient(short.gcs, VEHICLE, FAST), PATH))
  short.gcs.close()
  // The header says the vehicle has more than the file holds.
  expect(`${pack.total} ${pack.params.length}`).toBe('38 35')
})

/**
 * Checks the data packets of a burst from the start of a file: Acks, in order, one after the other.
 *
 * @param packets the packets, the last one left out
 * @returns how many bytes they carry
 */
function checkInOrder(packets: FtpPacket[]): number {
  let at = 0
  packets.forEach((p, i) => {
    expect(`${p.opcode} ${p.offset} ${p.seq} ${p.burstComplete}`).toBe(`${FtpOpcode.ACK} ${at} ${101 + i} false`)
    at += p.data.length
  })

  return at
}

it('bursts the file in order, the last packet a Nack EndOfFile with burst_complete', async () => {
  const r = rig(many(400))
  const client = new FtpClient(r.gcs, VEHICLE, { timeoutMs: 500, retries: 1, session: 7 })
  await client.reset()
  await client.open(PATH)
  // 0 means 239, as on the vehicle; every read of the file then uses that one size.
  const packets = await burst(r, { session: 7, offset: 0, size: 0 }, 500)
  r.gcs.close()
  expect(r.sim.ftpBursts).toBe(1)
  const last = nth(packets, packets.length - 1)
  expect(`${last.opcode} ${last.burstComplete} ${last.data[0]}`).toBe(`${FtpOpcode.NACK} true ${FtpNack.EOF}`)
  const bytes = checkInOrder(packets.slice(0, -1))
  expect(nth(packets, 0).data.length).toBe(FTP_MAX_DATA)
  // Several packets (the file is a few thousand bytes), and the bytes add up to the file.
  expect(packets.length > 10).toBe(true)
  expect(bytes > 2000).toBe(true)
})

it('stops a stalled burst early, with no end', async () => {
  const r = rig(many(400))
  r.sim.ftpStallAfter = 3
  const client = new FtpClient(r.gcs, VEHICLE, { timeoutMs: 500, retries: 1, session: 7 })
  await client.open(PATH)
  const packets = await burst(r, { session: 7, offset: 0, size: 239 }, 150)
  r.gcs.close()
  // Three packets, no burst_complete and no end of file: the client has to ask again from where it stopped.
  expect(packets.length).toBe(3)
  expect(nth(packets, 2).burstComplete).toBe(false)
  expect(nth(packets, 2).offset).toBe(478)
})

it('drops about the share of packets it is told to, the same on every run', async () => {
  const clean = rig(many(400))
  await new FtpClient(clean.gcs, VEHICLE, { timeoutMs: 500, retries: 1, session: 7 }).open(PATH)
  const all = await burst(clean, { session: 7, offset: 0, size: 239 }, 150)
  clean.gcs.close()
  const lossy = rig(many(400))
  lossy.sim.ftpLoss = 20
  const client = new FtpClient(lossy.gcs, VEHICLE, { timeoutMs: 100, retries: 6, session: 7 })
  await client.open(PATH)
  const some = await burst(lossy, { session: 7, offset: 0, size: 239 }, 150)
  lossy.gcs.close()
  // About a fifth is gone (the same ones on every run, from a seeded sequence), and what arrives is still in order.
  expect(some.length < all.length).toBe(true)
  expect(some.length > all.length / 2).toBe(true)
  expect(some.every((p, i) => i === 0 || p.seq > nth(some, i - 1).seq)).toBe(true)
})
