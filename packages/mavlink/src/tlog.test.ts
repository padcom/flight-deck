// The tlog reader and its writer: a recording round-trips at any chunk size; garbage in the middle costs the garbage; a
// frame with a wrong CRC, an unknown message, a signed frame, a step in time and a date that cannot be real are counted
// as what they are; a file cut at any byte is `cutEnd`, not damage; and hostile files (huge length fields, one repeated
// byte, random bytes) end, keep every byte accounted for and hold no more than a record.
import { expect, it } from 'vitest'
import { Heartbeat, MavType } from './dialects/minimal'
import { ParamValue, SysStatus } from './dialects/common'
import { TLOG_MAX_FRAME, TLOG_TIMESTAMP_LENGTH, TlogReader, type TlogRecord, TlogWriter, signedCopy } from './tlog'
import { MavLinkProtocolV2 } from './protocol'

/** 2026-11-12 in microseconds since 1970. */
const T0 = 1_794_500_000_000_000
/** A second in microseconds. */
const SECOND = 1_000_000

/** A frame of message 16777215, which no dialect has: header, 3 bytes of payload, any checksum. */
const UNKNOWN = [0xFD, 3, 0, 0, 9, 1, 1, 255, 255, 255, 1, 2, 3, 0x12, 0x34]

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

/** What a reader found of a file fed in chunks. */
interface Read {
  /** The records. */
  records: TlogRecord[]
  /** The reader. */
  reader: TlogReader
}

/**
 * Takes every record the reader has whole.
 *
 * @param out where to
 */
function drain(out: Read): void {
  for (let r = out.reader.next(); r !== null; r = out.reader.next()) {
    out.records.push(r)
  }
}

/**
 * Reads the file `chunk` bytes at a time, taking every record out before the next chunk is fed, then finishes.
 *
 * @param bytes the file
 * @param chunk the chunk size
 * @returns what was found
 */
function readAll(bytes: Uint8Array, chunk: number): Read {
  const out: Read = { records: [], reader: new TlogReader({ nowUs: T0 + 400 * SECOND }) }
  for (let at = 0; at < bytes.length; at += chunk) {
    out.reader.push(bytes.slice(at, Math.min(at + chunk, bytes.length)))
    drain(out)
  }
  out.reader.finish()
  // What the end of the file turned out to hold comes out of `next` too.
  drain(out)

  return out
}

/**
 * The 8 bytes of a timestamp, then `rest`.
 *
 * @param timeUs the time
 * @param rest the bytes after it
 * @returns the bytes
 */
function stamped(timeUs: number, rest: number[]): Uint8Array {
  const out = new Uint8Array(8 + rest.length)
  let t = timeUs
  for (let i = 7; i >= 0; i--) {
    out[i] = t % 256
    t = Math.floor(t / 256)
  }
  out.set(rest, 8)

  return out
}

/**
 * Every byte fed is in a record, in a skipped unknown frame, skipped as no record, or cut off at the end.
 *
 * @param r the reader
 * @returns true when every byte is accounted for
 */
function accounted(r: TlogReader): boolean {
  const p = r.report

  return p.bytesFed === p.bytesInRecords + p.bytesUnknown + p.bytesSkipped + p.bytesCut + r.waiting
}

/**
 * A recording of three messages a second apart, as MAVLink 2 and then MAVLink 1.
 *
 * @returns the writer
 */
function smallRecording(): TlogWriter {
  const w = new TlogWriter()
  w.addMessage(T0, heartbeat(), 1)
  w.addMessage(T0 + SECOND, new SysStatus(), 2)
  w.addMessage(T0 + 2 * SECOND, new ParamValue(), 3, { v2: false })

  return w
}

/**
 * The sequence numbers of the records, joined.
 *
 * @param got what was read
 * @returns e.g. `1,2`
 */
function seqs(got: Read): string {
  return got.records.map(r => r.seq).join(',')
}

it('reads back what the writer wrote, at any chunk size, with the report', () => {
  const bytes = smallRecording().bytes()
  for (const chunk of [1, 5, 17, 1_000_000]) {
    const got = readAll(bytes, chunk)
    const p = got.reader.report
    expect(got.records.length).toBe(3)
    expect(got.records.map(r => `${r.timeUs - T0}/${r.msgid}/${r.seq}/${r.v2 ? 2 : 1}`).join(' '))
      .toBe('0/0/1/2 1000000/1/2/2 2000000/22/3/1')
    expect([p.records, p.v1, p.v2, p.signed, p.segments, p.bytesSkipped]).toEqual([3, 1, 2, 0, 1, 0])
    expect(p.dated).toBe(true)
    expect(p.cutEnd).toBe(false)
    expect(p.byId.get(1)).toBe(1)
    expect(accounted(got.reader)).toBe(true)
    expect(p.firstUs).toBe(T0)
    expect(p.lastUs).toBe(T0 + 2 * SECOND)
  }
})

it('gives the frame as it was on the wire', () => {
  const w = new TlogWriter()
  const frame = new MavLinkProtocolV2(7, 9).serialize(heartbeat(), 5)
  w.add(T0, frame)
  const got = readAll(w.bytes(), 3)

  expect(got.records.length).toBe(1)
  const r = got.records[0]!
  expect(r.frame.length).toBe(frame.length)
  expect(r.sysid).toBe(7)
  expect(r.compid).toBe(9)
  expect(r.payload().length).toBe(frame[1])
  expect([...r.frame]).toEqual([...frame])
})

it('skips garbage in the middle and finds the next record', () => {
  const w = new TlogWriter()
  w.addMessage(T0, heartbeat(), 1)
  const noise = new Uint8Array(37)
  for (let i = 0; i < 37; i++) {
    noise[i] = (i * 29 + 3) % 256
  }
  w.raw(noise)
  w.addMessage(T0 + SECOND, heartbeat(), 2)
  const got = readAll(w.bytes(), 11)

  expect(seqs(got)).toBe('1,2')
  expect(got.reader.report.bytesSkipped >= 37).toBe(true)
  expect(got.reader.report.cutEnd).toBe(false)
  expect(accounted(got.reader)).toBe(true)
})

it('counts a frame with a wrong CRC and goes on', () => {
  const w = new TlogWriter()
  w.addMessage(T0, heartbeat(), 1)
  const bad = new MavLinkProtocolV2(1, 1).serialize(heartbeat(), 2)
  // One byte of the payload is changed: the CRC no longer matches.
  bad[10] = bad[10]! ^ 255
  w.add(T0 + SECOND, bad)
  w.addMessage(T0 + 2 * SECOND, heartbeat(), 3)
  const got = readAll(w.bytes(), 1000)

  expect(seqs(got)).toBe('1,3')
  expect(got.reader.report.crcFailures >= 1).toBe(true)
  expect(accounted(got.reader)).toBe(true)
})

it('skips an unknown message whole and counts it', () => {
  const w = new TlogWriter()
  w.addMessage(T0, heartbeat(), 1)
  const unknown = new Uint8Array(UNKNOWN)
  w.add(T0 + SECOND, unknown)
  w.addMessage(T0 + 2 * SECOND, heartbeat(), 3)
  const got = readAll(w.bytes(), 7)

  expect(seqs(got)).toBe('1,3')
  expect(got.reader.report.unknown).toBe(1)
  expect(got.reader.report.bytesUnknown).toBe(TLOG_TIMESTAMP_LENGTH + unknown.length)
  expect(got.reader.report.bytesSkipped).toBe(0)
  expect(accounted(got.reader)).toBe(true)
})

it('does not take noise for an unknown frame before the recording has begun', () => {
  const w = new TlogWriter()
  w.add(T0, new Uint8Array(UNKNOWN))
  const got = readAll(w.bytes(), 100)

  // Nothing says where the recording is yet: an unknown frame cannot be told from noise, so it is not a record and not
  // "unknown".
  expect(got.records.length).toBe(0)
  expect(got.reader.report.unknown).toBe(0)
  expect(accounted(got.reader)).toBe(true)
})

it('recognises a signed frame and does not verify it', () => {
  const w = new TlogWriter()
  const frame = new MavLinkProtocolV2(1, 1).serialize(heartbeat(), 4)
  w.add(T0, signedCopy(frame, Heartbeat.INFO.magic))
  w.addMessage(T0 + SECOND, heartbeat(), 5)
  const got = readAll(w.bytes(), 9)

  expect(got.records.length).toBe(2)
  expect(got.records[0]!.signed).toBe(true)
  expect(got.records[0]!.frame.length).toBe(frame.length + 13)
  expect(got.records[1]!.signed).toBe(false)
  expect(got.reader.report.signed).toBe(1)
  expect(accounted(got.reader)).toBe(true)
})

it('starts a segment at a step back and at a jump, and keeps the order of the file', () => {
  const w = new TlogWriter()
  w.addMessage(T0 + 10 * SECOND, heartbeat(), 1)
  w.addMessage(T0 + 11 * SECOND, heartbeat(), 2)
  // The clock goes back (a reboot of the recorder), then jumps forward by more than the gap.
  w.addMessage(T0 + 3 * SECOND, heartbeat(), 3)
  w.addMessage(T0 + 4 * SECOND, heartbeat(), 4)
  w.addMessage(T0 + 400 * SECOND, heartbeat(), 5)
  const got = readAll(w.bytes(), 50)

  // In the order of the file, never sorted; each record says its segment.
  expect(got.records.map(r => `${r.seq}:${r.segment}`).join(' ')).toBe('1:0 2:0 3:1 4:1 5:2')
  expect(got.reader.report.segments).toBe(3)
  expect(got.reader.report.backwards).toBe(1)
  expect(got.reader.report.jumps).toBe(1)
})

it('keeps a small step back in the segment and counts it as jitter', () => {
  const w = new TlogWriter()
  w.addMessage(T0, heartbeat(), 1)
  // 1 microsecond back, 3 milliseconds back, then 900 ms back from the latest time (steps do not add up).
  w.addMessage(T0 + SECOND - 1, heartbeat(), 2)
  w.addMessage(T0 + SECOND - 2, heartbeat(), 3)
  w.addMessage(T0 + SECOND - 3000, heartbeat(), 4)
  w.addMessage(T0 + SECOND + 200_000, heartbeat(), 5)
  w.addMessage(T0 + SECOND + 200_000 - 900_000, heartbeat(), 6)
  w.addMessage(T0 + 2 * SECOND, heartbeat(), 7)
  const got = readAll(w.bytes(), 40)

  expect(got.records.map(r => `${r.seq}:${r.segment}`).join(' ')).toBe('1:0 2:0 3:0 4:0 5:0 6:0 7:0')
  expect(got.reader.report.segments).toBe(1)
  expect(got.reader.report.backwards).toBe(0)
  expect(got.reader.report.jitter).toBe(3)
  expect(got.reader.report.lastUs).toBe(T0 + 2 * SECOND)

  // A minute back is a new segment.
  const w2 = new TlogWriter()
  w2.addMessage(T0 + 100 * SECOND, heartbeat(), 1)
  w2.addMessage(T0 + 110 * SECOND, heartbeat(), 2)
  w2.addMessage(T0 + 50 * SECOND, heartbeat(), 3)
  const got2 = readAll(w2.bytes(), 40)
  expect(got2.reader.report.segments).toBe(2)
  expect(got2.reader.report.backwards).toBe(1)
  expect(got2.reader.report.jitter).toBe(0)
})

it('keeps an unknown frame behind a jitter step', () => {
  const w = new TlogWriter()
  w.addMessage(T0, heartbeat(), 1)
  // A frame of message 16777215 (no dialect has it), stamped 2 ms before the record before it.
  w.raw(stamped(T0 - 2000, UNKNOWN))
  w.addMessage(T0 + SECOND, heartbeat(), 2)
  const got = readAll(w.bytes(), 7)

  expect(got.records.length).toBe(2)
  expect(got.reader.report.unknown).toBe(1)
  expect(got.reader.report.jitter).toBe(1)
  expect(got.reader.report.segments).toBe(1)
  expect(got.reader.report.bytesSkipped).toBe(0)
  expect(accounted(got.reader)).toBe(true)
})

it('rescans the tail: a false start at the end costs its bytes, the records behind it are given', () => {
  const w = new TlogWriter()
  w.addMessage(T0, heartbeat(), 1)
  // A timestamp and a header that claims 255 bytes of payload (a corrupted length), then two good records.
  w.raw(stamped(T0 + SECOND, [0xFD, 255, 0]))
  w.addMessage(T0 + 2 * SECOND, heartbeat(), 2)
  w.addMessage(T0 + 3 * SECOND, heartbeat(), 3)
  const got = readAll(w.bytes(), 1000)

  expect(seqs(got)).toBe('1,2,3')
  expect(got.reader.report.cutEnd).toBe(false)
  expect(got.reader.report.bytesSkipped).toBe(11)
  expect(accounted(got.reader)).toBe(true)

  // The same, one byte at a time.
  const slow = readAll(w.bytes(), 1)
  expect(seqs(slow)).toBe('1,2,3')
  expect(slow.reader.report.bytesSkipped).toBe(11)

  // A real start of a frame with nothing valid behind it is still cutEnd.
  const cut = new TlogWriter()
  cut.addMessage(T0, heartbeat(), 1)
  cut.raw(stamped(T0 + SECOND, [0xFD, 255, 0, 1, 1]))
  const end = readAll(cut.bytes(), 1000)
  expect(end.records.length).toBe(1)
  expect(end.reader.report.cutEnd).toBe(true)
  expect(end.reader.report.bytesSkipped).toBe(0)
  expect(accounted(end.reader)).toBe(true)
})

it('says a date that cannot be real is no date', () => {
  const early = new TlogWriter()
  early.addMessage(5_000_000, heartbeat(), 1)
  early.addMessage(6_000_000, heartbeat(), 2)
  expect(readAll(early.bytes(), 100).reader.report.dated).toBe(false)

  const far = new TlogWriter()
  far.addMessage(T0 + 800 * 86_400 * SECOND, heartbeat(), 1)
  expect(readAll(far.bytes(), 100).reader.report.dated).toBe(false)

  expect(readAll(smallRecording().bytes(), 100).reader.report.dated).toBe(true)
})

it('takes no record whose time has the top bit set', () => {
  const w = new TlogWriter()
  w.addMessage(T0, heartbeat(), 1)
  const frame = new MavLinkProtocolV2(1, 1).serialize(heartbeat(), 2)
  const record = new Uint8Array(8 + frame.length)
  record.set(frame, 8)
  record.fill(255, 0, 8)
  w.raw(record)
  w.addMessage(T0 + SECOND, heartbeat(), 3)
  const got = readAll(w.bytes(), 100)

  expect(seqs(got)).toBe('1,3')
  expect(accounted(got.reader)).toBe(true)
})

/**
 * Reads the recording cut at `cut` and checks that the whole records before the cut are given, and the rest is `cutEnd`.
 *
 * @param bytes the recording
 * @param ends the offsets where a record ends (0 first)
 * @param cut where it is cut
 */
function checkCut(bytes: Uint8Array, ends: number[], cut: number): void {
  const got = readAll(bytes.slice(0, cut), 13)
  const whole = ends.filter(e => e > 0 && e <= cut).length
  expect(got.records.length).toBe(whole)
  expect(got.reader.report.cutEnd).toBe(!ends.includes(cut))
  expect(got.reader.report.bytesSkipped).toBe(0)
  expect(got.reader.report.crcFailures).toBe(0)
  expect(accounted(got.reader)).toBe(true)
}

it('treats a file cut at any byte as cutEnd, not damage', () => {
  const bytes = smallRecording().bytes()
  const first = readAll(bytes, 1000)
  // The offsets where a record ends.
  const ends = [0]
  let at = 0
  for (const r of first.records) {
    at += TLOG_TIMESTAMP_LENGTH + r.frame.length
    ends.push(at)
  }

  for (let cut = 0; cut <= bytes.length; cut++) {
    checkCut(bytes, ends, cut)
  }
})

it('ends on a file of one repeated byte', () => {
  for (const value of [0, 0xFD, 0xFE, 0xFF, 0x80]) {
    const got = readAll(new Uint8Array(6000).fill(value), 997)
    expect(got.records.length).toBe(0)
    expect(accounted(got.reader)).toBe(true)
  }
})

it('ends on huge length fields without keeping more than a record', () => {
  // A record header that says 255 bytes of payload, over and over, with the signed flag: each claims a frame of 288
  // bytes.
  const pattern = [0, 0, 0, 0, 0, 0, 0, 0, 0xFD, 255, 1, 0]
  const bytes = Uint8Array.from({ length: 20_000 }, (_, i) => pattern[i % 12]!)
  const reader = new TlogReader()
  let most = 0
  for (let at = 0; at < bytes.length; at += 100) {
    reader.push(bytes.slice(at, at + 100))

    while (reader.next() !== null) {
      // nothing to take
    }
    most = Math.max(most, reader.waiting)
  }
  reader.finish()
  expect(most <= TLOG_TIMESTAMP_LENGTH + TLOG_MAX_FRAME).toBe(true)
  expect(reader.report.records).toBe(0)
  expect(accounted(reader)).toBe(true)
})

it('ends on random bytes with every byte accounted for', () => {
  let x = 12_345
  const bytes = new Uint8Array(30_000)
  for (let i = 0; i < bytes.length; i++) {
    // 64-bit arithmetic, as Pikoc's int: a JS number would lose the low bits of the product.
    x = Number((BigInt(x) * 1_103_515_245n + 12_345n) % 2_147_483_648n)
    bytes[i] = Math.floor(x / 65_536) % 256
  }

  for (const chunk of [1, 64, 4096]) {
    const got = readAll(bytes.slice(0, chunk === 1 ? 3000 : 30_000), chunk)
    expect(accounted(got.reader)).toBe(true)
    expect(got.reader.report.bytesInRecords + got.reader.report.bytesUnknown <= 3000 * 10).toBe(true)
  }
})

it('holds no more than a record whatever the chunk', () => {
  const w = new TlogWriter()
  for (let i = 0; i < 300; i++) {
    w.addMessage(T0 + i * 1000, heartbeat(), i % 256)
  }
  const got = readAll(w.bytes(), 1)

  expect(got.records.length).toBe(300)
  expect(got.reader.capacity <= 8192).toBe(true)
  expect(accounted(got.reader)).toBe(true)
})
