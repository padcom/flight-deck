// A streaming reader for a `.tlog`, the recording a ground station makes of a MAVLink link: for each record an 8-byte
// big-endian timestamp in microseconds since 1970, then one MAVLink 1 or 2 frame, exactly as it was on the wire. And the
// writer that makes one (for fixtures and tests, and for a program that records).
//
// The reader is for files of any size and any content. It takes the bytes in chunks of the caller's choosing (`push`)
// and gives the records one at a time (`next`); it holds the chunk and less than a record, never the file. It checks
// what it can:
//   - a frame of a message the dialect knows is whole only if its CRC (with the message's CRC-extra) matches; one that
//     does not is counted (`crcFailures`) and the reader looks again from the next byte, so garbage in the middle costs
//     the garbage;
//   - a frame of a message it does not know cannot have its CRC checked: it is skipped whole, counted as `unknown`
//     ("unverified unknown frames"), and only where its timestamp is where the recording is (not before the last
//     record, not far after it), so that noise is not mistaken for frames;
//   - a MAVLink 2 frame with the signed flag has its 13-byte signature skipped and counted (`signed`); it is NOT
//     verified (the key is not known here), and is never given as authentic;
//   - a timestamp that goes backwards, or jumps by more than `maxGapUs`, starts a new segment (`segment` of the record,
//     `segments` of the report) so that nothing draws a line across the gap; records stay in the order of the file,
//     never sorted;
//   - a timestamp the clock of the world cannot have had (before 2000, or beyond a year from now) makes the file
//     `dated: false`: the times are then relative to the first record;
//   - bytes that are no record are skipped and counted (`bytesSkipped`); a record cut by the end of the file is
//     `cutEnd`, which is not damage (a recording cut by a power loss is normal).
// Every byte fed is accounted for: `bytesFed` = `bytesInRecords` + `bytesUnknown` + `bytesSkipped` + `bytesCut` +
// `waiting`.
import { MSG_ID_MAGIC_NUMBER } from './dialects/magic-numbers'
import type { MavLinkData } from './data'
import { byteAt, copyInto, readUint } from './bytes'
import { x25crc } from './crc'
import { CHECKSUM_LENGTH, MavLinkProtocolV1, MavLinkProtocolV2, SIGNATURE_LENGTH } from './protocol'

/** The timestamp in front of every frame. */
export const TLOG_TIMESTAMP_LENGTH = 8

/** The longest frame: a MAVLink 2 header (10), 255 bytes of payload, the checksum and a signature. */
export const TLOG_MAX_FRAME = 10 + 255 + CHECKSUM_LENGTH + SIGNATURE_LENGTH

/** A step of time in a recording above this (microseconds) starts a new segment: 30 s. */
export const TLOG_MAX_GAP_US = 30_000_000

/**
 * A step back in time of up to this (microseconds) is jitter, not a new stretch: 1 s. Real recordings step back a little
 * (frames are stamped when they are received and written through a queue, several links swap, a clock is set by NTP);
 * only more than this is a step back that starts a segment.
 */
export const TLOG_JITTER_US = 1_000_000

/** 2000-01-01 in microseconds since 1970. */
const YEAR_2000_US = 946_684_800_000_000
/** A year (366 days) in microseconds. */
const A_YEAR_US = 31_622_400_000_000

/** What `step` gives when it skipped something and the search goes on. */
const AGAIN = 'again'

/** The options of a reader. */
export interface TlogOptions {
  /** The CRC-extra by message id: the messages the recording may carry (default: every generated dialect). */
  magicNumbers?: Map<number, number>
  /** A step of time above this starts a new segment (default `TLOG_MAX_GAP_US`). */
  maxGapUs?: number
  /** A step back of up to this is jitter and stays in the segment (default `TLOG_JITTER_US`). */
  jitterUs?: number
  /** The time now, in microseconds since 1970, for judging whether a timestamp can be real (default: the clock). */
  nowUs?: number
}

/** What a record is made of (the constructor's argument). */
export interface TlogRecordParts {
  /** Microseconds since 1970, as recorded. */
  timeUs: number
  /** The segment it is in. */
  segment: number
  /** The whole frame. */
  frame: Uint8Array
  /** Whether it is a MAVLink 2 frame. */
  v2: boolean
  /** Whether it carries a signature. */
  signed: boolean
  /** The message id. */
  msgid: number
}

/** One record of a recording: when, and the frame as it was on the wire. */
export class TlogRecord {
  /** Microseconds since 1970, as recorded (relative to something else if the file is not `dated`). */
  readonly timeUs: number
  /** Which stretch of the recording it is in: 0, and one more at every step back in time or jump forward. */
  readonly segment: number
  /** The whole frame, a copy. */
  readonly frame: Uint8Array
  /** Whether it is a MAVLink 2 frame. */
  readonly v2: boolean
  /** A MAVLink 2 frame that carries a signature: skipped, never verified. */
  readonly signed: boolean
  /** The message id. */
  readonly msgid: number
  /** The sender's system id. */
  readonly sysid: number
  /** The sender's component id. */
  readonly compid: number
  /** The sequence number. */
  readonly seq: number
  /** Where the record (its timestamp) begins in what the reader was fed: the byte offset in the file. */
  offset = 0

  /**
   * A record.
   *
   * @param parts what it is made of
   */
  constructor(parts: TlogRecordParts) {
    this.timeUs = parts.timeUs
    this.segment = parts.segment
    this.frame = parts.frame
    this.v2 = parts.v2
    this.signed = parts.signed
    this.msgid = parts.msgid
    const at = parts.v2 ? 5 : 3
    this.seq = byteAt(parts.frame, at - 1)
    this.sysid = byteAt(parts.frame, at)
    this.compid = byteAt(parts.frame, at + 1)
  }

  /**
   * The payload as it was sent (a MAVLink 2 payload may be cut short of its message's length: decoding reads zeros past
   * its end).
   *
   * @returns a copy of the payload
   */
  payload(): Uint8Array {
    const from = this.v2 ? MavLinkProtocolV2.PAYLOAD_OFFSET : MavLinkProtocolV1.PAYLOAD_OFFSET

    return this.frame.slice(from, from + byteAt(this.frame, 1))
  }
}

/** What a reader found, so far. */
export class TlogReport {
  /** Records given. */
  records = 0
  /** Records given as MAVLink 1 frames. */
  v1 = 0
  /** Records given as MAVLink 2 frames. */
  v2 = 0
  /** Of the MAVLink 2 ones, how many are signed. */
  signed = 0
  /** Records given, by message id. */
  readonly byId = new Map<number, number>()
  /** Frames of a known message whose CRC was wrong (a false start of a frame counts too). */
  crcFailures = 0
  /** Frames of messages the dialect does not have, skipped whole (their CRC could not be checked). */
  unknown = 0
  /** Steps of time backwards (by more than the jitter): each started a segment. */
  backwards = 0
  /** Jumps forward of more than the gap: each started a segment. */
  jumps = 0
  /** Steps back of up to the jitter (records and skipped unknown frames): counted, and no new segment. */
  jitter = 0
  /** The segments, 1 for a recording that never stepped. */
  segments = 0
  /** The first time as recorded, in microseconds; 0 before the first record. */
  firstUs = 0
  /** The last time as recorded, in microseconds; 0 before the first record. */
  lastUs = 0
  /** Whether the first timestamp can be a real date (2000 to a year from now). When it cannot, the times are relative. */
  dated = true
  /** The bytes fed. */
  bytesFed = 0
  /** The bytes in records. */
  bytesInRecords = 0
  /** The bytes in skipped unknown frames. */
  bytesUnknown = 0
  /** The bytes skipped as no record. */
  bytesSkipped = 0
  /** The bytes cut off at the end. */
  bytesCut = 0
  /** Whether the file ends in the middle of a record (normal for a recording that was cut), after `finish`. */
  cutEnd = false

  /**
   * Counts a record given.
   *
   * @param v2 whether it is a MAVLink 2 frame
   * @param signed whether it is signed
   * @param msgid its message id
   * @param bytes its bytes, timestamp included
   */
  count(v2: boolean, signed: boolean, msgid: number, bytes: number): void {
    this.records += 1
    this.bytesInRecords += bytes

    if (v2) {
      this.v2 += 1
    } else {
      this.v1 += 1
    }
    this.signed += Number(signed)
    this.byId.set(msgid, (this.byId.get(msgid) ?? 0) + 1)
  }
}

/**
 * Whether a byte is a MAVLink 1 or 2 start byte.
 *
 * @param b the byte
 * @returns true when it starts a frame
 */
function isStart(b: number): boolean {
  return b === MavLinkProtocolV1.START_BYTE || b === MavLinkProtocolV2.START_BYTE
}

/**
 * The length of the signature a MAVLink 2 frame with these incompatibility flags carries.
 *
 * @param flags the incompatibility flags
 * @returns 13 or 0
 */
function signatureLength(flags: number): number {
  return (flags & MavLinkProtocolV2.IFLAG_SIGNED) === 0 ? 0 : SIGNATURE_LENGTH
}

/** The reader. */
export class TlogReader {
  /** What it found so far. */
  readonly report = new TlogReport()
  private readonly magicNumbers: Map<number, number>
  private readonly maxGapUs: number
  private readonly jitterUs: number
  private readonly nowUs: number
  /** Records found in the tail by `finish` (a few at most), given by `next` first. */
  private readonly rescued: TlogRecord[] = []
  /** Set by `finish`: a start of a frame that is not whole is looked at, not waited for. */
  private ending = false
  private buffer = new Uint8Array(4096)
  private start = 0
  private end = 0
  /** The time of the last record given (or skipped as an unknown frame), -1 before the first. */
  private last = -1
  private segment = 0
  private done = false

  /**
   * A reader.
   *
   * @param options how it reads
   */
  constructor(options: TlogOptions = {}) {
    const o = { magicNumbers: MSG_ID_MAGIC_NUMBER, maxGapUs: TLOG_MAX_GAP_US, jitterUs: TLOG_JITTER_US, nowUs: null, ...options }
    this.magicNumbers = o.magicNumbers
    this.maxGapUs = o.maxGapUs
    this.jitterUs = o.jitterUs
    this.nowUs = o.nowUs ?? Date.now() * 1000
  }

  /**
   * The size of the buffer: a chunk and a record, whatever the file.
   *
   * @returns the size of the buffer
   */
  get capacity(): number {
    return this.buffer.length
  }

  /**
   * The bytes fed that no record has taken yet: less than a record, once `next` has returned null.
   *
   * @returns the bytes waiting
   */
  get waiting(): number {
    return this.end - this.start
  }

  /**
   * Feeds the next chunk of the file. Call `next` until it gives null before feeding another, so that only a record is
   * ever kept.
   *
   * @param chunk the bytes
   */
  push(chunk: Uint8Array): void {
    if (this.done) {
      return
    }
    this.report.bytesFed += chunk.length

    if (this.end + chunk.length > this.buffer.length) {
      this.grow(chunk.length)
    }
    copyInto(this.buffer, chunk, this.end)
    this.end += chunk.length
  }

  /**
   * Moves what is waiting to the front of a buffer that holds it and `more` bytes.
   *
   * @param more the bytes to make room for
   */
  private grow(more: number): void {
    const waitingNow = this.end - this.start
    let size = this.buffer.length
    while (waitingNow + more > size) {
      size *= 2
    }
    const moved = new Uint8Array(size)
    copyInto(moved, this.buffer.slice(this.start, this.end), 0)
    this.buffer = moved
    this.start = 0
    this.end = waitingNow
  }

  /**
   * The next record, or null when what is fed holds no more whole record (feed more, or `finish`).
   *
   * @returns the record
   */
  next(): TlogRecord | null {
    return this.rescued.shift() ?? this.scan()
  }

  /**
   * The next record in what is fed, skipping what is no record.
   *
   * @returns the record, or null when there is none whole
   */
  private scan(): TlogRecord | null {
    for (;;) {
      const r = this.step()
      if (r !== AGAIN) {
        return r
      }
    }
  }

  /**
   * One look at `start`: a record, null when more bytes are needed, or `AGAIN` when something was skipped.
   *
   * @returns what was found
   */
  private step(): TlogRecord | null | typeof AGAIN {
    if (this.end - this.start < TLOG_TIMESTAMP_LENGTH + 2) {
      return null
    }
    const need = this.needAt(this.start + TLOG_TIMESTAMP_LENGTH)
    if (need < 0) {
      this.skip(1)

      return AGAIN
    }

    return this.end - this.start < TLOG_TIMESTAMP_LENGTH + need ? this.short() : this.take(need)
  }

  /**
   * A frame that is not all here yet. At the end of the file this may be a false start with good records behind it:
   * then it costs one byte, as in the middle.
   *
   * @returns null to wait for more, or `AGAIN` when the byte was skipped
   */
  private short(): null | typeof AGAIN {
    if (this.ending && this.recordBehind()) {
      this.skip(1)

      return AGAIN
    }

    return null
  }

  /**
   * The length of the frame that starts at `at`, or -1 when no frame starts there.
   *
   * @param at where
   * @returns the length
   */
  private needAt(at: number): number {
    return isStart(byteAt(this.buffer, at)) ? this.frameLength(at) : -1
  }

  /**
   * The length of the frame that starts at `at`, or -1 when its header cannot be a frame's (flags that are not known).
   * The bytes of its header must be there: at least two for a MAVLink 1 frame, three for a MAVLink 2 one.
   *
   * @param at where
   * @returns the length
   */
  private frameLength(at: number): number {
    const payload = byteAt(this.buffer, at + 1)
    if (byteAt(this.buffer, at) === MavLinkProtocolV1.START_BYTE) {
      return MavLinkProtocolV1.PAYLOAD_OFFSET + payload + CHECKSUM_LENGTH
    }
    if (this.end - at < 3) {
      return TLOG_MAX_FRAME
    }
    const flags = byteAt(this.buffer, at + 2)
    if ((flags & 254) !== 0) {
      return -1
    }

    return MavLinkProtocolV2.PAYLOAD_OFFSET + payload + CHECKSUM_LENGTH + signatureLength(flags)
  }

  /**
   * Whether the frame at `at` is a MAVLink 2 one.
   *
   * @param at where
   * @returns true for MAVLink 2
   */
  private v2At(at: number): boolean {
    return byteAt(this.buffer, at) === MavLinkProtocolV2.START_BYTE
  }

  /**
   * Whether the frame at `at` is a signed MAVLink 2 one.
   *
   * @param at where
   * @returns true when it carries a signature
   */
  private signedAt(at: number): boolean {
    return this.v2At(at) && signatureLength(byteAt(this.buffer, at + 2)) > 0
  }

  /**
   * The message id of the frame at `at`.
   *
   * @param at where
   * @returns the message id
   */
  private msgidAt(at: number): number {
    return this.v2At(at) ? readUint(this.buffer, at + 7, 3) : byteAt(this.buffer, at + 5)
  }

  /**
   * Whether the CRC of the `need`-byte frame at `at` holds, with CRC-extra `magic`.
   *
   * @param at where
   * @param need its length
   * @param magic CRC-extra
   * @returns true when it holds
   */
  private crcHolds(at: number, need: number, magic: number): boolean {
    const crcAt = at + need - CHECKSUM_LENGTH - (this.signedAt(at) ? SIGNATURE_LENGTH : 0)

    return readUint(this.buffer, crcAt, 2) === x25crc(this.buffer, at + 1, crcAt, magic)
  }

  /**
   * Looks at the record at `start`, whose frame is `need` bytes and is all here: a record to give, or `AGAIN` when it
   * was skipped (one byte, or a whole frame of an unknown message) and the search goes on.
   *
   * @param need the frame's length
   * @returns the record, or `AGAIN`
   */
  private take(need: number): TlogRecord | typeof AGAIN {
    const at = this.start + TLOG_TIMESTAMP_LENGTH
    const time = this.timeAt(this.start)
    const msgid = this.msgidAt(at)
    const magic = this.magicNumbers.get(msgid)
    if (time < 0) {
      this.skip(1)

      return AGAIN
    }
    if (magic === undefined) {
      return this.skipUnknown(time, need)
    }
    if (!this.crcHolds(at, need, magic)) {
      this.report.crcFailures += 1
      this.skip(1)

      return AGAIN
    }

    return this.give(time, need, msgid)
  }

  /**
   * The length of a whole frame that starts at `p` (with its timestamp in front), or -1 when there is none.
   *
   * @param p where the record would start
   * @returns the frame's length, or -1
   */
  private fitsAt(p: number): number {
    if (this.end - p < TLOG_TIMESTAMP_LENGTH + 2 || byteAt(this.buffer, p) >= 128) {
      return -1
    }
    const need = this.needAt(p + TLOG_TIMESTAMP_LENGTH)

    // A need of -1 fits (there are more bytes than that), and stays -1.
    return this.end - p < TLOG_TIMESTAMP_LENGTH + need ? -1 : need
  }

  /**
   * Whether a whole record (a frame that is all here, with a CRC that holds or of a message the dialect lacks, at a time
   * where the recording is) starts at `p`, a position after `start`. Changes nothing.
   *
   * @param p where
   * @returns true when one does
   */
  private validAt(p: number): boolean {
    const need = this.fitsAt(p)
    if (need < 0) {
      return false
    }
    const at = p + TLOG_TIMESTAMP_LENGTH
    const magic = this.magicNumbers.get(this.msgidAt(at))
    if (magic === undefined) {
      return this.plausible(this.timeAt(p))
    }

    return this.crcHolds(at, need, magic)
  }

  /**
   * Whether a whole record starts anywhere after `start` (at the end of the file: the start at `start` was false).
   *
   * @returns true when one does
   */
  private recordBehind(): boolean {
    for (let p = this.start + 1; p < this.end; p++) {
      if (this.validAt(p)) {
        return true
      }
    }

    return false
  }

  /**
   * Whether a time is where the recording is: after a first record, not more than the jitter before the last, not more
   * than the gap after.
   *
   * @param time the time (µs)
   * @returns true when it is
   */
  private plausible(time: number): boolean {
    return this.last >= 0 && time >= 0 && time + this.jitterUs >= this.last && time - this.last <= this.maxGapUs
  }

  /**
   * A frame of a message that is not in the dialect: skipped whole if its time is where the recording is, else it was
   * noise.
   *
   * @param time its time (µs)
   * @param need its length
   * @returns `AGAIN`
   */
  private skipUnknown(time: number, need: number): typeof AGAIN {
    if (!this.plausible(time)) {
      this.skip(1)

      return AGAIN
    }
    if (time < this.last) {
      this.report.jitter += 1
    } else {
      this.last = time
    }
    this.report.unknown += 1
    this.report.bytesUnknown += TLOG_TIMESTAMP_LENGTH + need
    this.start += TLOG_TIMESTAMP_LENGTH + need

    return AGAIN
  }

  /**
   * A whole record: the segment it is in, the counts, and the record itself.
   *
   * @param time its time (µs)
   * @param need its frame's length
   * @param msgid its message id
   * @returns the record
   */
  private give(time: number, need: number, msgid: number): TlogRecord {
    const at = this.start + TLOG_TIMESTAMP_LENGTH
    const v2 = this.v2At(at)
    const signed = this.signedAt(at)
    this.note(time)
    const frame = this.buffer.slice(at, at + need)
    // buffer[start] is the byte `bytesFed - (end - start)` of what was fed.
    const offset = this.report.bytesFed - (this.end - this.start)
    this.report.count(v2, signed, msgid, TLOG_TIMESTAMP_LENGTH + need)
    this.start += TLOG_TIMESTAMP_LENGTH + need
    const record = new TlogRecord({ timeUs: time, segment: this.segment, frame, v2, signed, msgid })
    record.offset = offset

    return record
  }

  /**
   * Takes the time of a record into the report: the first one, a step back or a jump forward (a new segment), and the
   * last.
   *
   * @param time the time (µs)
   */
  private note(time: number): void {
    if (this.report.records === 0) {
      this.first(time)
    } else if (time < this.last && this.last - time <= this.jitterUs) {
      // A little back: jitter. `last` stays the latest time, so that steps back do not add up to a segment.
      this.report.jitter += 1

      return
    } else {
      this.stepped(time)
    }
    this.last = time
    this.report.lastUs = time
  }

  /**
   * The first record's time: the first segment, and whether the file is dated.
   *
   * @param time the time (µs)
   */
  private first(time: number): void {
    this.report.firstUs = time
    this.report.segments = 1
    this.report.dated = time >= YEAR_2000_US && time <= this.nowUs + A_YEAR_US
  }

  /**
   * A later record's time: a step back or a jump forward starts a segment.
   *
   * @param time the time (µs)
   */
  private stepped(time: number): void {
    if (time < this.last) {
      this.newSegment()
      this.report.backwards += 1
    } else if (time - this.last > this.maxGapUs) {
      this.newSegment()
      this.report.jumps += 1
    }
  }

  /** Starts a new segment. */
  private newSegment(): void {
    this.segment += 1
    this.report.segments += 1
  }

  /**
   * The timestamp at `at` as microseconds, or -1 when it is more than an int can hold (the top bit set: no date there).
   *
   * @param at where
   * @returns the time (µs), or -1
   */
  private timeAt(at: number): number {
    if (byteAt(this.buffer, at) >= 128) {
      return -1
    }
    let us = 0
    for (let i = 0; i < 8; i++) {
      us = us * 256 + byteAt(this.buffer, at + i)
    }

    return us
  }

  /**
   * Drops `n` bytes that are no record.
   *
   * @param n how many
   */
  private skip(n: number): void {
    this.report.bytesSkipped += n
    this.start += n
  }

  /**
   * The end of the file: what is left is the start of a record that was cut (`cutEnd`, not damage). Call `next` until it
   * gives null first. Nothing is read after this.
   */
  finish(): void {
    if (this.done) {
      return
    }
    // The tail is looked at again, a byte at a time from a false start: only a real, incomplete start of a frame is
    // `cutEnd`.
    this.ending = true
    this.rescue()
    this.done = true
    const left = this.end - this.start
    if (left > 0) {
      this.report.cutEnd = true
      this.report.bytesCut = left
      this.start = this.end
    }
  }

  /** Keeps the records the tail still holds, for `next`. */
  private rescue(): void {
    for (let rest = this.scan(); rest !== null; rest = this.scan()) {
      this.rescued.push(rest)
    }
  }
}

/** How `TlogWriter.addMessage` frames a message. */
export interface TlogMessageOptions {
  /** MAVLink 2 (default) or 1. */
  v2?: boolean
  /** The sender's system id (default 1). */
  sysid?: number
  /** The sender's component id (default 1). */
  compid?: number
}

/** A writer of a recording, for fixtures and tests (and for a program that records): a timestamp and a frame for each record. */
export class TlogWriter {
  private buffer = new Uint8Array(4096)
  private length = 0

  /**
   * A record of a frame (as it is on the wire) at a time in microseconds since 1970.
   *
   * @param timeUs the time (µs)
   * @param frame the frame
   */
  add(timeUs: number, frame: Uint8Array): void {
    this.reserve(TLOG_TIMESTAMP_LENGTH + frame.length)
    let rest = timeUs
    for (let i = 7; i >= 0; i--) {
      this.buffer[this.length + i] = rest % 256
      rest = Math.floor(rest / 256)
    }
    copyInto(this.buffer, frame, this.length + TLOG_TIMESTAMP_LENGTH)
    this.length += TLOG_TIMESTAMP_LENGTH + frame.length
  }

  /**
   * A record of a message, as a MAVLink 2 (or 1) frame from a system and component with a sequence number. Throws a
   * MavLinkError for a message MAVLink 1 cannot carry.
   *
   * @param timeUs the time (µs)
   * @param message the message
   * @param seq the sequence number
   * @param options the version, system and component (MAVLink 2 from 1/1 by default)
   */
  addMessage(timeUs: number, message: MavLinkData, seq = 0, options: TlogMessageOptions = {}): void {
    const o = { v2: true, sysid: 1, compid: 1, ...options }
    const protocol = o.v2 ? new MavLinkProtocolV2(o.sysid, o.compid) : new MavLinkProtocolV1(o.sysid, o.compid)
    this.add(timeUs, protocol.serialize(message, seq))
  }

  /**
   * Bytes that are no record, as they are (garbage in the middle, or the start of a record).
   *
   * @param bytes the bytes
   */
  raw(bytes: Uint8Array): void {
    this.reserve(bytes.length)
    copyInto(this.buffer, bytes, this.length)
    this.length += bytes.length
  }

  /**
   * The bytes of the recording so far.
   *
   * @returns the size
   */
  get size(): number {
    return this.length
  }

  /**
   * The recording so far.
   *
   * @returns a copy of its bytes
   */
  bytes(): Uint8Array {
    return this.buffer.slice(0, this.length)
  }

  /**
   * Makes room for `more` bytes.
   *
   * @param more how many
   */
  private reserve(more: number): void {
    if (this.length + more <= this.buffer.length) {
      return
    }
    let size = this.buffer.length
    while (this.length + more > size) {
      size *= 2
    }
    const moved = new Uint8Array(size)
    copyInto(moved, this.buffer.slice(0, this.length), 0)
    this.buffer = moved
  }
}

/**
 * A MAVLink 2 frame made signed: the signed flag set (and the checksum made again, since the flags are in it) and 13 bytes
 * of signature that are not a signature (a reader does not verify them). For tests.
 *
 * @param frame the frame
 * @param magic its message's CRC-extra
 * @returns the signed copy
 */
export function signedCopy(frame: Uint8Array, magic: number): Uint8Array {
  const out = new Uint8Array(frame.length + SIGNATURE_LENGTH)
  copyInto(out, frame, 0)
  out[2] = byteAt(out, 2) | MavLinkProtocolV2.IFLAG_SIGNED
  const crcAt = frame.length - CHECKSUM_LENGTH
  const crc = x25crc(out, 1, crcAt, magic)
  out[crcAt] = crc & 255
  out[crcAt + 1] = (crc >> 8) & 255

  return out
}
