// MAVLink 1 and 2 frames: headers, payloads, checksums, serialization and signing (node-mavlink's MavLinkProtocolV1,
// MavLinkProtocolV2, MavLinkPacketSignature and MavLinkPacket).
import type { MavLinkData, MessageInfo } from './data'
import { byteAt, readUint, toHex, writeUint } from './bytes'
import { x25crc } from './crc'
import { sha256 } from './sha256'

export const CHECKSUM_LENGTH = 2

export const SIGNATURE_LENGTH = 13

/** What went wrong with a frame or a message. */
export class MavLinkError extends Error {
  /**
   * An error.
   *
   * @param code `INVALID_START_BYTE`, `UNSUPPORTED_BY_V1`, `INVALID_KEY`, …
   * @param message what happened
   */
  constructor(readonly code: string, message: string) {
    super(message)
    this.name = 'MavLinkError'
  }
}

/** A frame's header. */
export class MavLinkPacketHeader {
  /** From a tlog: when the packet was recorded, in ms since 1970 (UTC). */
  timestamp: number | null = null
  /** The start byte: 0xFE (v1) or 0xFD (v2). */
  magic = 0
  /** The payload's length as sent. */
  payloadLength = 0
  /** MAVLink 2 incompatibility flags. */
  incompatibilityFlags = 0
  /** MAVLink 2 compatibility flags. */
  compatibilityFlags = 0
  /** The sequence number. */
  seq = 0
  /** The sender's system id. */
  sysid = 0
  /** The sender's component id. */
  compid = 0
  /** The message id. */
  msgid = 0
}

/**
 * The signature at the end of a signed MAVLink 2 frame: link id (1 byte), timestamp (6 bytes, 10 µs units since 2015)
 * and the first 6 bytes of SHA-256(key + frame up to the signature's last 6 bytes).
 */
export class MavLinkPacketSignature {
  /**
   * A key from a passphrase, as Mission Planner makes them: its SHA-256.
   *
   * @param passphrase the passphrase
   * @returns the key
   */
  static key(passphrase: string): Uint8Array {
    return sha256(passphrase)
  }

  /**
   * The signature of a frame.
   *
   * @param frame the whole signed frame
   */
  constructor(readonly frame: Uint8Array) {}

  private get at(): number {
    return this.frame.length - SIGNATURE_LENGTH
  }

  /**
   * The link id.
   *
   * @returns the link id
   */
  get linkId(): number {
    return byteAt(this.frame, this.at)
  }

  /**
   * Sets the link id.
   *
   * @param value the link id
   */
  setLinkId(value: number): void {
    this.frame[this.at] = value & 0xFF
  }

  /**
   * The timestamp, in 10 µs units since 2015.
   *
   * @returns the timestamp, in 10 µs units since 2015
   */
  get timestamp(): number {
    return readUint(this.frame, this.at + 1, 6)
  }

  /**
   * Sets the timestamp.
   *
   * @param value 10 µs units since 2015
   */
  setTimestamp(value: number): void {
    writeUint(this.frame, this.at + 1, 6, value)
  }

  /**
   * The 6 signature bytes, as lowercase hex (node-mavlink's form).
   *
   * @returns the 6 signature bytes, as lowercase hex (node-mavlink's form)
   */
  get signature(): string {
    return toHex(this.frame.slice(this.at + 7, this.at + 13))
  }

  /**
   * Sets the 6 signature bytes.
   *
   * @param value at least 6 bytes
   */
  setSignature(value: Uint8Array): void {
    this.frame.set(value.subarray(0, 6), this.at + 7)
  }

  /**
   * The signature this frame should carry under `key`.
   *
   * @param key the key
   * @returns 6 bytes
   */
  calculate(key: Uint8Array): Uint8Array {
    const data = new Uint8Array(key.length + this.frame.length - 6)
    data.set(key)
    data.set(this.frame.subarray(0, this.frame.length - 6), key.length)

    return sha256(data).slice(0, 6)
  }

  /**
   * Whether the frame's signature is the one `key` makes.
   *
   * @param key the key
   * @returns true when it matches
   */
  matches(key: Uint8Array): boolean {
    return toHex(this.calculate(key)) === this.signature
  }

  /**
   * The text form.
   *
   * @returns the signature in node-mavlink's form
   */
  toString(): string {
    return `linkid: ${this.linkId}, timestamp ${this.timestamp}, signature ${this.signature}`
  }
}

/** A version of the protocol: how frames of it are laid out. */
export abstract class MavLinkProtocol {
  /** The system id node-mavlink sends with: a ground station's. */
  static readonly SYS_ID = 254
  /** The component id node-mavlink sends with. */
  static readonly COMP_ID = 1

  /**
   * A sender.
   *
   * @param sysid the system id frames are sent with
   * @param compid the component id frames are sent with
   */
  constructor(public sysid = MavLinkProtocol.SYS_ID, public compid = MavLinkProtocol.COMP_ID) {}

  /** `MAV_V1` or `MAV_V2`. */
  abstract name(): string

  /** The start byte. */
  abstract startByte(): number

  /** Where the payload starts in a frame. */
  abstract payloadOffset(): number

  /**
   * `message` as a frame.
   *
   * @param message the message
   * @param seq the sequence number
   */
  abstract serialize(message: MavLinkData, seq: number): Uint8Array

  /**
   * The header of `frame`.
   *
   * @param frame the frame
   * @param timestamp its tlog timestamp
   */
  abstract header(frame: Uint8Array, timestamp?: number | null): MavLinkPacketHeader

  /**
   * The checksum `frame` carries.
   *
   * @param frame the frame
   * @returns the CRC
   */
  crc(frame: Uint8Array): number {
    return readUint(frame, this.payloadOffset() + byteAt(frame, 1), 2)
  }

  /**
   * The payload bytes of `frame` (as sent: a MAVLink 2 payload may be truncated; decoding reads zeros past its end).
   *
   * @param frame the frame
   * @returns a copy of the payload
   */
  payload(frame: Uint8Array): Uint8Array {
    return frame.slice(this.payloadOffset(), this.payloadOffset() + byteAt(frame, 1))
  }

  /**
   * The signature of `frame`, if it's a signed MAVLink 2 frame.
   *
   * @param frame the frame
   * @param header its header
   */
  abstract signature(frame: Uint8Array, header: MavLinkPacketHeader): MavLinkPacketSignature | null

  /**
   * The message in `payload`, as `info` describes it.
   *
   * @param payload the payload
   * @param info the message class
   * @returns the message
   */
  data(payload: Uint8Array, info: MessageInfo): MavLinkData {
    return info.decode(payload)
  }

  /**
   * Writes the CRC (over everything after the start byte, then CRC-extra) into the frame's last two bytes.
   *
   * @param frame the frame
   * @param magic CRC-extra
   * @returns the frame
   */
  protected finish(frame: Uint8Array, magic: number): Uint8Array {
    const at = frame.length - CHECKSUM_LENGTH
    writeUint(frame, at, 2, x25crc(frame, 1, at, magic))

    return frame
  }
}

/** MAVLink 1: start byte 0xFE, a 6-byte header, one-byte message ids, no extensions, no signing. */
export class MavLinkProtocolV1 extends MavLinkProtocol {
  static readonly NAME = 'MAV_V1'
  static readonly START_BYTE = 0xFE
  static readonly PAYLOAD_OFFSET = 6

  override name(): string {
    return MavLinkProtocolV1.NAME
  }

  override startByte(): number {
    return MavLinkProtocolV1.START_BYTE
  }

  override payloadOffset(): number {
    return MavLinkProtocolV1.PAYLOAD_OFFSET
  }

  /**
   * MAVLink 1 has no signing.
   *
   * @returns null
   */
  override signature(): null {
    return null
  }

  /**
   * A v1 frame carries the base payload: extension fields are MAVLink 2 only (the MAVLink spec; node-mavlink 2.3.0 sends
   * them in v1 frames too). Ids above 255 don't fit.
   *
   * @param message the message
   * @param seq the sequence number
   * @returns the frame
   */
  override serialize(message: MavLinkData, seq: number): Uint8Array {
    const info = message.info()
    if (info.id > 255) {
      const why = `${info.name} (id ${info.id}) can't be sent as MAVLink 1: its id needs MAVLink 2`
      throw new MavLinkError('UNSUPPORTED_BY_V1', why)
    }
    const full = new Uint8Array(info.payloadLength)
    message.encode(full, 0)
    const n = info.basePayloadLength
    const frame = new Uint8Array(MavLinkProtocolV1.PAYLOAD_OFFSET + n + CHECKSUM_LENGTH)
    frame.set([MavLinkProtocolV1.START_BYTE, n, seq & 0xFF, this.sysid, this.compid, info.id])
    frame.set(full.subarray(0, n), MavLinkProtocolV1.PAYLOAD_OFFSET)

    return this.finish(frame, info.magic)
  }

  override header(frame: Uint8Array, timestamp: number | null = null): MavLinkPacketHeader {
    if (frame.length < MavLinkProtocolV1.PAYLOAD_OFFSET || frame[0] !== MavLinkProtocolV1.START_BYTE) {
      throw new MavLinkError('INVALID_START_BYTE', 'not a MAVLink 1 frame')
    }
    const h = new MavLinkPacketHeader()
    h.timestamp = timestamp
    h.magic = byteAt(frame, 0)
    h.payloadLength = byteAt(frame, 1)
    h.seq = byteAt(frame, 2)
    h.sysid = byteAt(frame, 3)
    h.compid = byteAt(frame, 4)
    h.msgid = byteAt(frame, 5)

    return h
  }
}

/**
 * MAVLink 2: start byte 0xFD, a 10-byte header, three-byte message ids, extensions, payloads without their trailing
 * zeros, and optional signing.
 */
export class MavLinkProtocolV2 extends MavLinkProtocol {
  static readonly NAME = 'MAV_V2'
  static readonly START_BYTE = 0xFD
  static readonly PAYLOAD_OFFSET = 10
  /** The incompatibility flag of a signed frame. */
  static readonly IFLAG_SIGNED = 0x01
  /** Signature timestamps count 10 µs units from 2015-01-01 (UTC); this is that day in ms since 1970. */
  static readonly SIGNATURE_START_TIME = 1_420_070_400_000

  /** The compatibility flags frames are sent with. */
  compatibilityFlags = 0

  /**
   * A MAVLink 2 sender.
   *
   * @param sysid the system id frames are sent with
   * @param compid the component id frames are sent with
   * @param incompatibilityFlags the incompatibility flags frames are sent with
   */
  constructor(sysid = MavLinkProtocol.SYS_ID, compid = MavLinkProtocol.COMP_ID, public incompatibilityFlags = 0) {
    super(sysid, compid)
  }

  override name(): string {
    return MavLinkProtocolV2.NAME
  }

  override startByte(): number {
    return MavLinkProtocolV2.START_BYTE
  }

  override payloadOffset(): number {
    return MavLinkProtocolV2.PAYLOAD_OFFSET
  }

  override serialize(message: MavLinkData, seq: number): Uint8Array {
    const info = message.info()
    const full = new Uint8Array(info.payloadLength)
    message.encode(full, 0)
    // Trailing zero bytes aren't sent (the first byte always is, per the MAVLink spec).
    let n = full.length
    while (n > 1 && full[n - 1] === 0) {
      n -= 1
    }
    const frame = new Uint8Array(MavLinkProtocolV2.PAYLOAD_OFFSET + n + CHECKSUM_LENGTH)
    const flags = [this.incompatibilityFlags, this.compatibilityFlags]
    frame.set([MavLinkProtocolV2.START_BYTE, n, ...flags, seq & 0xFF, this.sysid, this.compid])
    writeUint(frame, 7, 3, info.id)
    frame.set(full.subarray(0, n), MavLinkProtocolV2.PAYLOAD_OFFSET)

    return this.finish(frame, info.magic)
  }

  /**
   * `frame` (serialized with the IFLAG_SIGNED flag set) with a signature for `linkId` under `key`, at `timestamp`.
   *
   * @param frame the frame
   * @param linkId the link id
   * @param key the 32-byte key
   * @param timestamp ms since 1970
   * @returns the signed frame
   */
  sign(frame: Uint8Array, linkId: number, key: Uint8Array, timestamp: number): Uint8Array {
    const signed = new Uint8Array(frame.length + SIGNATURE_LENGTH)
    signed.set(frame)
    const s = new MavLinkPacketSignature(signed)
    s.setLinkId(linkId)
    s.setTimestamp((timestamp - MavLinkProtocolV2.SIGNATURE_START_TIME) * 100)
    s.setSignature(s.calculate(key))

    return signed
  }

  override header(frame: Uint8Array, timestamp: number | null = null): MavLinkPacketHeader {
    if (frame.length < MavLinkProtocolV2.PAYLOAD_OFFSET || frame[0] !== MavLinkProtocolV2.START_BYTE) {
      throw new MavLinkError('INVALID_START_BYTE', 'not a MAVLink 2 frame')
    }
    const h = new MavLinkPacketHeader()
    h.timestamp = timestamp
    h.magic = byteAt(frame, 0)
    h.payloadLength = byteAt(frame, 1)
    h.incompatibilityFlags = byteAt(frame, 2)
    h.compatibilityFlags = byteAt(frame, 3)
    h.seq = byteAt(frame, 4)
    h.sysid = byteAt(frame, 5)
    h.compid = byteAt(frame, 6)
    h.msgid = readUint(frame, 7, 3)

    return h
  }

  override signature(frame: Uint8Array, header: MavLinkPacketHeader): MavLinkPacketSignature | null {
    return (header.incompatibilityFlags & MavLinkProtocolV2.IFLAG_SIGNED) === 0 ? null : new MavLinkPacketSignature(frame)
  }
}

/** A parsed frame. */
export class MavLinkPacket {
  /** The whole frame. */
  readonly buffer: Uint8Array
  /** Its header. */
  readonly header: MavLinkPacketHeader
  /** Its payload. */
  readonly payload: Uint8Array
  /** Its checksum. */
  readonly crc: number
  /** Its protocol version. */
  readonly protocol: MavLinkProtocol
  /** Its signature, if signed. */
  readonly signature: MavLinkPacketSignature | null

  /**
   * A packet of these parts.
   *
   * @param parts the parts
   */
  constructor(parts: Pick<MavLinkPacket, 'buffer' | 'header' | 'payload' | 'crc' | 'protocol' | 'signature'>) {
    this.buffer = parts.buffer
    this.header = parts.header
    this.payload = parts.payload
    this.crc = parts.crc
    this.protocol = parts.protocol
    this.signature = parts.signature
  }

  /**
   * The text form.
   *
   * @returns the packet in one line, as node-mavlink's `debug()` writes it
   */
  debug(): string {
    const crcHex = `0x${toHex(Uint8Array.of(this.crc >> 8, this.crc & 0xFF))}`
    const sig = this.signature === null ? '' : `, ${this.signature.toString()}`
    const h = this.header

    return `Packet (proto: ${this.protocol.name()}, sysid: ${h.sysid}, compid: ${h.compid}, msgid: ${h.msgid}, `
      + `seq: ${h.seq}, plen: ${h.payloadLength}, crc: ${crcHex}${sig})`
  }
}

/**
 * The protocol whose frames start with `startByte`.
 *
 * @param startByte the start byte
 * @returns the protocol, or null
 */
export function protocolOf(startByte: number): MavLinkProtocol | null {
  if (startByte === MavLinkProtocolV1.START_BYTE) {
    return new MavLinkProtocolV1()
  }

  return startByte === MavLinkProtocolV2.START_BYTE ? new MavLinkProtocolV2() : null
}

/** node-mavlink's MavLinkPacketParser: a whole frame (as the splitter gives them) as a packet. */
export class MavLinkPacketParser {
  /**
   * Parses a frame.
   *
   * @param frame the frame
   * @param timestamp its tlog timestamp
   * @returns the packet
   */
  parse(frame: Uint8Array, timestamp: number | null = null): MavLinkPacket {
    const p = protocolOf(frame[0] ?? -1)
    if (p === null) {
      throw new MavLinkError('INVALID_START_BYTE', 'a frame starts with 0xFE or 0xFD')
    }
    const header = p.header(frame, timestamp)

    return new MavLinkPacket({
      buffer: frame, header, payload: p.payload(frame), crc: p.crc(frame), protocol: p, signature: p.signature(frame, header),
    })
  }
}
