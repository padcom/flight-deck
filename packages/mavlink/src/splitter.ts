// node-mavlink's MavLinkPacketSplitter: whole frames out of a byte stream, checked against their CRC-extra. A frame of
// a known message with a bad CRC drops one byte (its start byte was a false match); a frame of an unknown message is
// skipped whole.
import { MSG_ID_MAGIC_NUMBER } from './dialects/magic-numbers'
import { byteAt, readUint } from './bytes'
import { x25crc } from './crc'
import { CHECKSUM_LENGTH, MavLinkProtocolV1, MavLinkProtocolV2, SIGNATURE_LENGTH } from './protocol'

/** A frame the splitter found, with its tlog timestamp (ms since 1970) if it came from a tlog. */
export interface RawPacket {
  /** The whole frame. */
  buffer: Uint8Array
  /** When it was recorded (tlog only). */
  timestamp: number | null
}

/** How a splitter works. */
export interface SplitterOptions {
  /** CRC-extra by message id: the messages this stream may carry (default: every generated dialect). */
  magicNumbers?: Map<number, number>
  /** The most bytes kept while waiting for the rest of a frame (default 64 KiB); past it the oldest go (as invalid). */
  maxBuffer?: number
  /** Called with each frame whose CRC is wrong (for diagnostics). */
  onCrcError?: (frame: Uint8Array) => void
}

/**
 * Whether a byte is a frame's start byte.
 *
 * @param b the byte
 * @returns true for 0xFE and 0xFD
 */
function isStartByte(b: number): boolean {
  return b === MavLinkProtocolV1.START_BYTE || b === MavLinkProtocolV2.START_BYTE
}

/** Where a candidate frame is, and how long it is. */
interface Candidate {
  at: number
  v2: boolean
  /** The whole frame's length, or -1 while its length byte hasn't arrived. */
  length: number
}

/** Frames out of a byte stream. */
export class MavLinkPacketSplitter {
  private readonly magicNumbers: Map<number, number>
  private readonly maxBuffer: number
  private readonly onCrcError: ((frame: Uint8Array) => void) | null
  /** The bytes before each frame: a tlog's timestamp. */
  private readonly lead: number
  private buffer = new Uint8Array(4096)
  /** The bytes waiting are buffer[start, end). */
  private start = 0
  private end = 0
  /** Where the search for the next start byte goes on from (start <= scan <= end). */
  private scan = 0
  private valid = 0
  private invalid = 0
  private unknown = 0

  /**
   * A splitter.
   *
   * @param options how it works
   * @param tlog whether each frame is preceded by an 8-byte big-endian timestamp in µs
   */
  constructor(options: SplitterOptions = {}, private readonly tlog = false) {
    const o = { magicNumbers: MSG_ID_MAGIC_NUMBER, maxBuffer: 65536, onCrcError: null, ...options }
    this.magicNumbers = o.magicNumbers
    this.maxBuffer = o.maxBuffer
    this.onCrcError = o.onCrcError
    this.lead = tlog ? 8 : 0
  }

  /**
   * Frames whose CRC matched.
   *
   * @returns frames whose CRC matched
   */
  get validPackets(): number {
    return this.valid
  }

  /**
   * Frames of known messages whose CRC didn't match, and bytes dropped from an overfull buffer.
   *
   * @returns frames of known messages whose CRC didn't match, and bytes dropped from an overfull buffer
   */
  get invalidPackets(): number {
    return this.invalid
  }

  /**
   * Frames of messages missing from `magicNumbers`.
   *
   * @returns frames of messages missing from `magicNumbers`
   */
  get unknownPackets(): number {
    return this.unknown
  }

  /**
   * Bytes waiting for the rest of a frame.
   *
   * @returns bytes waiting for the rest of a frame
   */
  get buffered(): number {
    return this.end - this.start
  }

  /** Sets the counters back to 0. */
  resetCounters(): void {
    this.valid = 0
    this.invalid = 0
    this.unknown = 0
  }

  /**
   * The frames `chunk` completes.
   *
   * @param chunk the bytes received
   * @returns the frames
   */
  push(chunk: Uint8Array): RawPacket[] {
    this.append(chunk)
    const out: RawPacket[] = []
    for (let c = this.next(); c !== null; c = this.next()) {
      this.take(c, out)
    }
    this.bound()

    return out
  }

  /**
   * The next whole candidate frame, or null when there's none yet (what's waiting is kept for the next push).
   *
   * @returns the candidate
   */
  private next(): Candidate | null {
    const at = this.findStart()
    if (at < 0) {
      // In a tlog keep the last 8 bytes: they may be the next frame's timestamp.
      this.start = Math.max(this.start, this.end - this.lead)
      this.scan = this.end

      return null
    }
    const c = this.candidate(at)
    if (this.end - at < Math.max(c.length, this.payloadOffset(c.v2) + CHECKSUM_LENGTH)) {
      // Wait for the rest. A tlog frame keeps its timestamp (node-mavlink 2.3.0 loses frames a chunk boundary cut).
      this.start = at - this.lead
      this.scan = at

      return null
    }

    return c
  }

  /**
   * The candidate frame starting at `at`.
   *
   * @param at where its start byte is
   * @returns the candidate
   */
  private candidate(at: number): Candidate {
    const v2 = this.buffer[at] === MavLinkProtocolV2.START_BYTE
    if (this.end - at < 3) {
      return { at, v2, length: -1 }
    }
    const signed = v2 && (byteAt(this.buffer, at + 2) & MavLinkProtocolV2.IFLAG_SIGNED) !== 0

    const length = this.payloadOffset(v2) + byteAt(this.buffer, at + 1) + CHECKSUM_LENGTH

    return { at, v2, length: length + (signed ? SIGNATURE_LENGTH : 0) }
  }

  /**
   * Where a frame's payload starts.
   *
   * @param v2 whether it's MAVLink 2
   * @returns the offset
   */
  private payloadOffset(v2: boolean): number {
    return v2 ? MavLinkProtocolV2.PAYLOAD_OFFSET : MavLinkProtocolV1.PAYLOAD_OFFSET
  }

  /**
   * Takes a whole candidate: a frame when its CRC matches, else skipped as unknown or invalid.
   *
   * @param c the candidate
   * @param out where frames go
   */
  private take(c: Candidate, out: RawPacket[]): void {
    const msgid = c.v2 ? readUint(this.buffer, c.at + 7, 3) : byteAt(this.buffer, c.at + 5)
    const magic = this.magicNumbers.get(msgid)
    if (magic === undefined) {
      this.unknown += 1
      this.consume(c.at + c.length)

      return
    }
    const crcAt = c.at + this.payloadOffset(c.v2) + byteAt(this.buffer, c.at + 1)
    if (readUint(this.buffer, crcAt, 2) === x25crc(this.buffer, c.at + 1, crcAt, magic)) {
      this.valid += 1
      out.push({ buffer: this.buffer.slice(c.at, c.at + c.length), timestamp: this.readTimestamp(c.at) })
      this.consume(c.at + c.length)
    } else {
      this.falseStart(c)
    }
  }

  /**
   * A false start byte: look again from the next byte (a tlog frame there still needs the 8 bytes before it, so what's
   * consumed stays).
   *
   * @param c the candidate whose CRC didn't match
   */
  private falseStart(c: Candidate): void {
    this.invalid += 1
    this.onCrcError?.(this.buffer.slice(c.at, c.at + c.length))
    this.scan = c.at + 1

    if (!this.tlog) {
      this.start = this.scan
    }
  }

  /**
   * Drops everything before `to`, zeroing it: a SETUP_SIGNING frame carries a key, which must not stay in memory.
   *
   * @param to the first byte kept
   */
  private consume(to: number): void {
    this.buffer.fill(0, this.start, to)
    this.start = to
    this.scan = to
  }

  /**
   * The first start byte from `scan` on (in a tlog, with 8 bytes before it).
   *
   * @returns where, or -1
   */
  private findStart(): number {
    const from = Math.max(this.scan, this.start + this.lead)
    const i = this.buffer.subarray(from, this.end).findIndex(isStartByte)

    return i < 0 ? -1 : from + i
  }

  /**
   * The tlog timestamp before the frame at `at`.
   *
   * @param at where the frame starts
   * @returns ms since 1970, or null outside a tlog
   */
  private readTimestamp(at: number): number | null {
    if (!this.tlog) {
      return null
    }
    let us = 0n
    for (let i = at - 8; i < at; i++) {
      us = (us << 8n) | BigInt(byteAt(this.buffer, i))
    }

    return Number(us / 1000n)
  }

  /**
   * Adds `chunk` after what's waiting, moving it to the front (and growing the buffer) when it must.
   *
   * @param chunk the bytes
   */
  private append(chunk: Uint8Array): void {
    const waiting = this.end - this.start
    if (this.end + chunk.length > this.buffer.length) {
      let size = this.buffer.length
      while (waiting + chunk.length > size) {
        size *= 2
      }
      const next = new Uint8Array(size)
      next.set(this.buffer.subarray(this.start, this.end))
      this.buffer = next
      this.scan -= this.start
      this.start = 0
      this.end = waiting
    }
    this.buffer.set(chunk, this.end)
    this.end += chunk.length
  }

  /**
   * What's left waiting is bounded: the oldest bytes go (noise that looks like the start of a long frame must not grow
   * the buffer forever). Frames are taken out first, so a large chunk loses nothing.
   */
  private bound(): void {
    if (this.end - this.start > this.maxBuffer) {
      this.invalid += 1
      this.start = this.end - this.maxBuffer
      this.scan = Math.max(this.scan, this.start)
    }
  }
}

/** node-mavlink's MavLinkTLogPacketSplitter: frames from a tlog, each with its timestamp. */
export class MavLinkTLogPacketSplitter extends MavLinkPacketSplitter {
  /**
   * A tlog splitter.
   *
   * @param options how it works
   */
  constructor(options: SplitterOptions = {}) {
    super(options, true)
  }
}
