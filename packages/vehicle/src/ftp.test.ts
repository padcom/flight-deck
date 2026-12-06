// The FTP packet and the client, against a scripted vehicle on the other end of an in-memory pipe.
import {
  FileTransferProtocol, MavLinkConnection, MavLinkProtocolV2, MemoryStream, delay, type Received,
} from '@flight-deck/mavlink'
import { expect, it } from 'vitest'
import {
  FTP_MAX_DATA, FtpClient, FtpNack, FtpOpcode, type FtpOptions, FtpPacket, errorOfNack, ftpMessage, ftpPacketOf,
} from './ftp'
import type { Target } from './operations'

const VEHICLE: Target = { system: 1, component: 1 }
const FAST: FtpOptions = { timeoutMs: 60, retries: 2, session: 7 }
const PATH = '@PARAM/param.pck'

/**
 * A copy of a packet.
 *
 * @param p the packet
 * @returns the copy
 */
function copyOf(p: FtpPacket): FtpPacket {
  return Object.assign(new FtpPacket(), p)
}

/**
 * The bytes as text.
 *
 * @param b the bytes
 * @returns the text
 */
function textOf(b: Uint8Array): string {
  return new TextDecoder().decode(b)
}

/** A pretend vehicle's FTP server: serves one file, logs what it is asked, and misbehaves as told. */
class FakeFtp {
  readonly conn: MavLinkConnection
  readonly log: string[] = []
  file: Uint8Array = new Uint8Array(0)
  /** The first this many requests are not answered. */
  ignore = 0
  silent = false
  /** Answers the first OpenFileRO with "no session free". */
  noSessionsOnce = false
  /** Answers every ReadFile with this Nack error (-1: no). */
  readNack = -1
  readErrno = 0
  /** Answers ReadFile at the wrong offset. */
  wrongOffset = false
  /** Sends wrong replies before the right one: another sequence number, another request, a size too big. */
  junk = false
  /** Sends only the wrong replies. */
  onlyJunk = false
  /** Answers OpenFileRO with an Ack that has no size, and ReadFile with an Ack that has no bytes. */
  emptyAcks = false

  /**
   * A server.
   *
   * @param stream its end of the pipe
   * @param component the component it sends from
   */
  constructor(stream: MemoryStream, component = 1) {
    this.conn = new MavLinkConnection(stream, { protocol: new MavLinkProtocolV2(1, component) })
    this.conn.on(r => this.handle(r))
  }

  /**
   * Takes a request.
   *
   * @param r a message
   */
  private handle(r: Received): void {
    const m = r.message
    if (this.silent || !(m instanceof FileTransferProtocol)) {
      return
    }
    const req = ftpPacketOf(m)
    this.log.push(`${req.opcode} s${req.session} o${req.offset} n${req.size} q${req.seq}`)

    if (this.ignore > 0) {
      this.ignore -= 1

      return
    }
    this.reply(req)
  }

  /**
   * Answers a request.
   *
   * @param req the request
   */
  private reply(req: FtpPacket): void {
    const p = new FtpPacket()
    p.seq = (req.seq + 1) & 0xFFFF
    p.session = req.session
    p.reqOpcode = req.opcode
    p.offset = req.offset
    p.opcode = FtpOpcode.ACK

    if (req.opcode === FtpOpcode.OPEN_FILE_RO) {
      this.answerOpen(req, p)
    } else if (req.opcode === FtpOpcode.READ_FILE) {
      this.answerRead(req, p)
    }
    this.emptied(req, p)
    this.sendJunk(p)

    if (!this.onlyJunk) {
      this.send(p)
    }
  }

  /**
   * Fills in the answer to an OpenFileRO.
   *
   * @param req the request
   * @param p the answer
   */
  private answerOpen(req: FtpPacket, p: FtpPacket): void {
    if (this.noSessionsOnce) {
      this.noSessionsOnce = false
      this.nack(p, FtpNack.NO_SESSIONS_AVAILABLE, 0)
    } else if (textOf(req.data) === PATH) {
      p.data = Uint8Array.of(this.file.length & 0xFF, (this.file.length >> 8) & 0xFF, (this.file.length >> 16) & 0xFF, 0)
      p.size = 4
    } else {
      this.nack(p, FtpNack.FILE_NOT_FOUND, 0)
    }
  }

  /**
   * Fills in the answer to a ReadFile.
   *
   * @param req the request
   * @param p the answer
   */
  private answerRead(req: FtpPacket, p: FtpPacket): void {
    if (this.readNack >= 0) {
      this.nack(p, this.readNack, this.readErrno)
    } else if (req.offset >= this.file.length) {
      this.nack(p, FtpNack.EOF, 0)
    } else {
      p.data = this.file.slice(req.offset, req.offset + req.size)
      p.size = p.data.length
      p.offset = req.offset + Number(this.wrongOffset)
    }
  }

  /**
   * Empties the Ack of an open or a read, when told to.
   *
   * @param req the request
   * @param p the answer
   */
  private emptied(req: FtpPacket, p: FtpPacket): void {
    const opensOrReads = [FtpOpcode.OPEN_FILE_RO, FtpOpcode.READ_FILE].includes(req.opcode as 4 | 5)
    if (this.emptyAcks && opensOrReads && p.opcode === FtpOpcode.ACK) {
      p.data = new Uint8Array(0)
      p.size = 0
    }
  }

  /**
   * Sends the wrong replies, when told to.
   *
   * @param p the right reply
   */
  private sendJunk(p: FtpPacket): void {
    if (!(this.junk || this.onlyJunk)) {
      return
    }
    const wrongSeq = copyOf(p)
    wrongSeq.seq = (p.seq + 5) & 0xFFFF
    this.send(wrongSeq)
    const wrongRequest = copyOf(p)
    wrongRequest.reqOpcode = FtpOpcode.TERMINATE_SESSION
    this.send(wrongRequest)
    const tooBig = copyOf(p)
    tooBig.data = new Uint8Array(0)
    tooBig.size = 240
    this.send(tooBig)
  }

  /**
   * Makes an answer a Nack.
   *
   * @param p the answer
   * @param error the MAV_FTP_ERR
   * @param errno the errno, for FAIL_ERRNO
   */
  private nack(p: FtpPacket, error: number, errno: number): void {
    p.opcode = FtpOpcode.NACK
    p.data = error === FtpNack.FAIL_ERRNO ? Uint8Array.of(error, errno) : Uint8Array.of(error)
    p.size = p.data.length
  }

  /**
   * Sends a packet.
   *
   * @param p the packet
   */
  private send(p: FtpPacket): void {
    void this.conn.send(ftpMessage(VEHICLE, p))
  }

  /**
   * How many requests of this opcode were seen.
   *
   * @param opcode the opcode
   * @returns the count
   */
  count(opcode: number): number {
    return this.log.filter(line => line.startsWith(`${opcode} `)).length
  }
}

/**
 * A file of `n` bytes that tell where they are.
 *
 * @param n its size
 * @returns the file
 */
function fileOf(n: number): Uint8Array {
  return Uint8Array.from({ length: n }, (_, i) => (i * 7 + 3) & 0xFF)
}

/**
 * A ground station and a pretend vehicle, both running.
 *
 * @param component the component the vehicle answers from
 * @returns the ground station's connection and the server
 */
function rig(component = 1): { gcs: MavLinkConnection, server: FakeFtp } {
  const [a, b] = MemoryStream.pair()
  const gcs = new MavLinkConnection(a)
  const server = new FakeFtp(b, component)
  void gcs.run()
  void server.conn.run()

  return { gcs, server }
}

/**
 * The code a payload is refused with.
 *
 * @param b the payload
 * @returns the code, or "ok"
 */
function failureOf(b: Uint8Array): string {
  try {
    FtpPacket.fromPayload(b)

    return 'ok'
  } catch (error) {
    return (error as { code: string }).code
  }
}

// --- the packet ---

it('lays out its header as documented', () => {
  const p = new FtpPacket()
  p.seq = 0x1234
  p.session = 5
  p.opcode = FtpOpcode.BURST_READ_FILE
  p.size = 3
  p.reqOpcode = FtpOpcode.READ_FILE
  p.burstComplete = true
  p.offset = 0x01020304
  p.data = Uint8Array.of(9, 8, 7)
  const b = p.toPayload()
  expect(b.length).toBe(251)
  // seq u16, session, opcode, size, req_opcode, burst_complete, padding, offset u32, data: little-endian, as documented.
  expect([...b.subarray(0, 15)]).toEqual([0x34, 0x12, 5, 15, 3, 5, 1, 0, 4, 3, 2, 1, 9, 8, 7])
})

it('round-trips every opcode, with the most data and the extreme values', () => {
  for (const opcode of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 128, 129]) {
    const p = new FtpPacket()
    p.seq = 65535
    p.session = 255
    p.opcode = opcode
    p.reqOpcode = 4
    p.size = FTP_MAX_DATA
    p.offset = 0xFFFFFFFF
    p.data = fileOf(FTP_MAX_DATA)
    const q = FtpPacket.fromPayload(p.toPayload())
    expect(`${q.seq} ${q.session} ${q.opcode} ${q.reqOpcode} ${q.size} ${q.offset} ${q.burstComplete}`).toBe(
      `65535 255 ${opcode} 4 ${FTP_MAX_DATA} 4294967295 false`,
    )
    expect(q.data.length).toBe(FTP_MAX_DATA)
    expect(q.data[238]).toBe(p.data[238])
  }
})

it('refuses payloads that are not packets, and more data than a packet carries', () => {
  expect(failureOf(new Uint8Array(5))).toBe('FTP_PROTOCOL')
  const big = new Uint8Array(251)
  big[4] = 240
  expect(failureOf(big)).toBe('FTP_PROTOCOL')
  // A reply that says it carries 100 bytes in a payload that has fewer.
  const cut = new Uint8Array(20)
  cut[3] = FtpOpcode.ACK
  cut[4] = 100
  expect(failureOf(cut)).toBe('FTP_PROTOCOL')
  const tooMuch = new FtpPacket()
  tooMuch.data = new Uint8Array(240)
  expect(() => tooMuch.toPayload()).toThrow(expect.objectContaining({ code: 'FTP_PROTOCOL' }))
})

it('rides in FILE_TRANSFER_PROTOCOL with the target and 251 payload bytes', () => {
  const p = new FtpPacket()
  p.seq = 3
  p.opcode = FtpOpcode.OPEN_FILE_RO
  p.session = 2
  p.data = new TextEncoder().encode('ab')
  p.size = 2
  const m = ftpMessage(VEHICLE, p)
  expect(`${m.targetNetwork} ${m.targetSystem} ${m.targetComponent} ${m.payload.length}`).toBe('0 1 1 251')
  const q = ftpPacketOf(m)
  expect(`${q.seq} ${q.opcode} ${q.session} ${textOf(q.data)}`).toBe('3 4 2 ab')
})

it('names the errors of a Nack', () => {
  const p = new FtpPacket()
  p.opcode = FtpOpcode.NACK
  const cases: [number, number, string][] = [
    [FtpNack.EOF, 0, 'FTP_EOF'],
    [FtpNack.FILE_NOT_FOUND, 0, 'FTP_NOT_FOUND'],
    [FtpNack.NO_SESSIONS_AVAILABLE, 0, 'FTP_NO_SESSIONS'],
    [FtpNack.INVALID_SESSION, 0, 'FTP_INVALID_SESSION'],
    [FtpNack.FILE_PROTECTED, 0, 'FTP_PROTECTED'],
    [FtpNack.FILE_EXISTS, 0, 'FTP_EXISTS'],
    [FtpNack.FAIL_ERRNO, 22, 'FTP_ERRNO'],
    [FtpNack.FAIL, 0, 'FTP_FAILED'],
    [FtpNack.UNKNOWN_COMMAND, 0, 'FTP_UNKNOWN_COMMAND'],
  ]
  for (const [error, errno, name] of cases) {
    p.data = Uint8Array.of(error, errno)
    const e = errorOfNack('x', p)
    expect(e.code).toBe(name)
    expect(e.errno).toBe(errno)
  }
})

// --- the client ---

/**
 * Reads the open file chunk by chunk to its end, checking every byte.
 *
 * @param client the client
 * @param file what the file holds
 * @returns how many bytes were read
 */
async function readToEnd(client: FtpClient, file: Uint8Array): Promise<number> {
  let at = 0
  // eslint-disable-next-line no-await-in-loop -- one read after the other
  for (let chunk = await client.read(at); chunk !== null; chunk = await client.read(at)) {
    expect([...chunk]).toEqual([...file.subarray(at, at + chunk.length)])
    at += chunk.length
  }

  return at
}

it('resets, opens, reads a file to its end and terminates, on its own session', async () => {
  const r = rig()
  r.server.file = fileOf(600)
  const client = new FtpClient(r.gcs, VEHICLE, FAST)
  await client.reset()
  expect(await client.open(PATH)).toBe(600)
  const got = await readToEnd(client, r.server.file)
  await client.terminate()
  r.gcs.close()
  expect(got).toBe(600)
  // Reset, open, three reads and the read that finds the end, terminate: in that order, on the client's session.
  expect(r.server.log.map(line => line.split(' ').slice(0, 2).join('')).join(',')).toBe('2s0,4s7,5s7,5s7,5s7,5s7,1s7')
})

it('asks for the same explicit size in every read', async () => {
  const r = rig()
  r.server.file = fileOf(500)
  const client = new FtpClient(r.gcs, VEHICLE, FAST)
  await client.open(PATH)
  await client.read(0)
  await client.read(239)
  await client.read(478)
  r.gcs.close()

  // Never 0 (the packed parameter file would read nothing): always the explicit 239.
  for (const line of r.server.log.filter(l => l.startsWith('5 '))) {
    expect(line.includes('n239')).toBe(true)
  }
})

it('asks again after a timeout with the same sequence number', async () => {
  const r = rig()
  r.server.file = fileOf(10)
  r.server.ignore = 2
  const client = new FtpClient(r.gcs, VEHICLE, FAST)
  const size = await client.open(PATH)
  r.gcs.close()
  expect(size).toBe(10)
  expect(r.server.log.length).toBe(3)
  expect(new Set(r.server.log.map(line => line.split(' ')[4])).size).toBe(1)
})

it('times out when nothing answers, after the tries', async () => {
  const r = rig()
  r.server.silent = true
  const client = new FtpClient(r.gcs, VEHICLE, FAST)
  const started = Date.now()
  await expect(client.open(PATH)).rejects.toMatchObject({ code: 'FTP_TIMEOUT' })
  const took = Date.now() - started
  r.gcs.close()
  expect(took >= 150 && took < 1000).toBe(true)
})

it('recovers from a vehicle with no session free by resetting and asking again', async () => {
  const r = rig()
  r.server.file = fileOf(10)
  r.server.noSessionsOnce = true
  const client = new FtpClient(r.gcs, VEHICLE, FAST)
  expect(await client.open(PATH)).toBe(10)
  r.gcs.close()
  // Open, refused; reset; open again.
  expect(r.server.log.map(line => line.split(' ')[0]).join(',')).toBe('4,2,4')
})

it('says what the vehicle refuses: no such file, an errno', async () => {
  const r = rig()
  r.server.file = fileOf(10)
  const client = new FtpClient(r.gcs, VEHICLE, FAST)
  await expect(client.open('@PARAM/nothing')).rejects.toMatchObject({ code: 'FTP_NOT_FOUND' })
  await client.open(PATH)
  r.server.readNack = FtpNack.FAIL_ERRNO
  r.server.readErrno = 22
  await expect(client.read(0)).rejects.toMatchObject({ code: 'FTP_ERRNO', errno: 22 })
  r.gcs.close()
})

it('ignores a reply from another component', async () => {
  // A reply from another component of the system is not the vehicle's: the client keeps waiting, and times out.
  const r = rig(9)
  r.server.file = fileOf(10)
  const client = new FtpClient(r.gcs, VEHICLE, FAST)
  await expect(client.open(PATH)).rejects.toMatchObject({ code: 'FTP_TIMEOUT' })
  r.gcs.close()
})

it('refuses a reply for another offset than the one asked', async () => {
  const r = rig()
  r.server.file = fileOf(300)
  r.server.wrongOffset = true
  const client = new FtpClient(r.gcs, VEHICLE, FAST)
  await client.open(PATH)
  await expect(client.read(0)).rejects.toMatchObject({ code: 'FTP_PROTOCOL' })
  r.gcs.close()
})

it('uses the right reply when wrong ones (another sequence number, another request, too big) come first', async () => {
  const r = rig()
  r.server.file = fileOf(300)
  r.server.junk = true
  const client = new FtpClient(r.gcs, VEHICLE, FAST)
  await client.reset()
  expect(await client.open(PATH)).toBe(300)
  const chunk = await client.read(0)
  r.gcs.close()
  expect(chunk?.length).toBe(239)
  expect(chunk?.[5]).toBe(r.server.file[5])
})

it('times out, and does not panic, when only wrong replies come', async () => {
  const r = rig()
  r.server.file = fileOf(300)
  r.server.onlyJunk = true
  const client = new FtpClient(r.gcs, VEHICLE, FAST)
  await expect(client.open(PATH)).rejects.toMatchObject({ code: 'FTP_TIMEOUT' })
  r.gcs.close()
})

it('refuses an Ack that has no size when opening, and an empty Ack for a read that is not at the end', async () => {
  const r = rig()
  r.server.file = fileOf(300)
  r.server.emptyAcks = true
  const client = new FtpClient(r.gcs, VEHICLE, FAST)
  await expect(client.open(PATH)).rejects.toMatchObject({ code: 'FTP_PROTOCOL' })
  // A read that gets no bytes, and no end of file: never an empty chunk (a loop over the offsets would not move).
  r.server.emptyAcks = false
  await client.open(PATH)
  r.server.emptyAcks = true
  await expect(client.read(0)).rejects.toMatchObject({ code: 'FTP_PROTOCOL' })
  r.gcs.close()
})

it('brings read size, session, retries and timeout into range', async () => {
  const r = rig()
  r.server.file = fileOf(600)
  // Over-large, zero and negative values do not wrap, read nothing or skip sending.
  const client = new FtpClient(r.gcs, VEHICLE, { timeoutMs: 60, retries: -3, readSize: 1000, session: 300 })
  expect(`${client.readSize} ${client.session}`).toBe('239 255')
  expect(await client.open(PATH)).toBe(600)
  const chunk = await client.read(0)
  expect(chunk?.length).toBe(239)
  expect(r.server.log[1]).toMatch(/s255.*n239/u)
  const zero = new FtpClient(r.gcs, VEHICLE, { readSize: 0, session: 0, timeoutMs: 0 })
  expect(`${zero.readSize} ${zero.session}`).toBe('1 1')
  const negative = new FtpClient(r.gcs, VEHICLE, { readSize: -4, session: -1 })
  expect(`${negative.readSize} ${negative.session}`).toBe('1 1')
  r.gcs.close()
})

it('fails with FTP_ABORTED when cancelled, and still sends the terminate', async () => {
  const r = rig()
  r.server.file = fileOf(300)
  const ac = new AbortController()
  const client = new FtpClient(r.gcs, VEHICLE, { timeoutMs: 400, retries: 3, session: 7, signal: ac.signal })
  await client.open(PATH)
  // The vehicle goes quiet; the user cancels while a read waits for its reply.
  r.server.silent = true
  const pending = client.read(0)
  await delay(30)
  ac.abort()
  await expect(pending).rejects.toMatchObject({ code: 'FTP_ABORTED' })
  // The terminate is sent after a cancel (best effort, bounded), and never throws, though nobody answers it.
  r.server.silent = false
  await client.terminate()
  r.gcs.close()
  expect(r.server.count(FtpOpcode.TERMINATE_SESSION)).toBe(1)
})

it('does not even ask when it is cancelled already', async () => {
  const r = rig()
  const ac = new AbortController()
  ac.abort()
  const client = new FtpClient(r.gcs, VEHICLE, { timeoutMs: 60, retries: 1, session: 7, signal: ac.signal })
  await expect(client.open(PATH)).rejects.toMatchObject({ code: 'FTP_ABORTED' })
  r.gcs.close()
  expect(r.server.log.length).toBe(0)
})

it('never throws from terminate, and waits only briefly', async () => {
  const r = rig()
  r.server.silent = true
  const client = new FtpClient(r.gcs, VEHICLE, FAST)
  const started = Date.now()
  await client.terminate()
  r.gcs.close()
  // Once, and briefly: not the whole retry schedule.
  expect(Date.now() - started < 400).toBe(true)
})
