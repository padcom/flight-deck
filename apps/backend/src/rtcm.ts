// RTCM 3 corrections of a GPS base station: finding the messages in a byte stream (0xD3, ten bits of length, the message, a CRC),
// and cutting them into GPS_RTCM_DATA messages (at most four of 180 bytes each).
import type { RtkState } from '@flight-deck/contract'
import { GpsRtcmData } from '@flight-deck/mavlink'

/** The first byte of a message. */
const PREAMBLE = 0xD3
/** The bytes before a message's own (the preamble and its length), and the CRC's after. */
const HEAD = 3
const TAIL = 3
/** The bytes a GPS_RTCM_DATA takes. */
const PART = 180
/** The most of them for one message. */
const MOST_PARTS = 4

/**
 * The CRC of RTCM 3 (CRC-24Q).
 *
 * @param bytes the bytes
 * @returns the CRC
 */
export function crc24q(bytes: Uint8Array): number {
  let crc = 0

  for (const byte of bytes) {
    crc ^= byte << 16

    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc << 1) ^ ((crc & 0x80_00_00) === 0 ? 0 : 0x1_86_4C_FB)
    }
  }

  return crc & 0xFF_FF_FF
}

/**
 * The number of a whole message's kind (1005, 1077, …).
 *
 * @param frame the message, whole
 * @returns its number
 */
export function rtcmKind(frame: Uint8Array): number {
  return (frame[3]! << 4) | (frame[4]! >> 4)
}

/** The bit at which a message about satellites (MSM) says which. */
const MASK_AT = HEAD * 8 + 73

/**
 * How many satellites a message is about.
 *
 * @param frame the message, whole
 * @returns how many, or undefined for a message of another kind
 */
export function satellitesOf(frame: Uint8Array): number | undefined {
  const msm = /^1(?:0[7-9]|1[0-3])[1-7]$/u.test(String(rtcmKind(frame)))
  const bits = Array.from({ length: 64 }, (_, i) => (frame[(MASK_AT + i) >> 3]! >> (7 - ((MASK_AT + i) & 7))) & 1)

  return msm && frame.length > HEAD + 25 ? bits.reduce((sum, bit) => sum + bit, 0) : undefined
}

/**
 * Whether a frame's CRC is right.
 *
 * @param frame the frame, whole
 * @returns true when it is
 */
function sound(frame: Uint8Array): boolean {
  const at = frame.length - TAIL

  return crc24q(frame.subarray(0, at)) === ((frame[at]! << 16) | (frame[at + 1]! << 8) | frame[at + 2]!)
}

/**
 * A signed number of 38 bits, as RTCM has distances.
 *
 * @param bytes the bytes
 * @param at its first bit
 * @returns the number
 */
function signed38(bytes: Uint8Array, at: number): number {
  const bits = Array.from({ length: 38 }, (_, i) => (bytes[(at + i) >> 3]! >> (7 - ((at + i) & 7))) & 1)

  return bits.reduce((sum, bit, i) => sum * 2 + (i === 0 ? -bit : bit), 0)
}

/**
 * Where a place of the earth's axes is (WGS 84).
 *
 * @param x metres towards the zero meridian
 * @param y metres towards 90° east
 * @param z metres towards the north pole
 * @returns the place (the height above the ellipsoid)
 */
function geodetic(x: number, y: number, z: number): NonNullable<RtkState['base']> {
  const [a, e2] = [6_378_137, 0.006_694_379_990_14]
  const p = Math.hypot(x, y)
  let lat = Math.atan2(z, p * (1 - e2))

  for (let i = 0; i < 6; i += 1) {
    const n = a / Math.sqrt(1 - e2 * Math.sin(lat) ** 2)
    lat = Math.atan2(z + e2 * n * Math.sin(lat), p)
  }
  const alt = p * Math.cos(lat) + z * Math.sin(lat) - a * Math.sqrt(1 - e2 * Math.sin(lat) ** 2)

  return { lat: lat * 180 / Math.PI, lon: Math.atan2(y, x) * 180 / Math.PI, alt }
}

/**
 * Where a base says it is.
 *
 * @param frame a message
 * @returns the place, or undefined when the message is another, or says none
 */
export function basePlace(frame: Uint8Array): RtkState['base'] {
  if (![1005, 1006].includes(rtcmKind(frame)) || frame.length < HEAD + 19 + TAIL) {
    return undefined
  }
  const [x, y, z] = [58, 98, 138].map(at => signed38(frame, at) / 10_000)

  return Math.hypot(x!, y!, z!) < 6_000_000 ? undefined : geodetic(x!, y!, z!)
}

/** Finds the messages in a stream. */
export class RtcmSplitter {
  private bytes = new Uint8Array(0)

  /**
   * Takes bytes.
   *
   * @param chunk the bytes
   * @returns the whole messages they end, CRC checked
   */
  push(chunk: Uint8Array): Uint8Array[] {
    this.bytes = Uint8Array.from([...this.bytes, ...chunk])
    const found: Uint8Array[] = []

    for (let length = this.next(); length > 0; length = this.next()) {
      found.push(...this.take(length))
    }

    return found
  }

  /**
   * The length of the frame the bytes begin with, after dropping those before it.
   *
   * @returns the length, or 0 when it is not all there
   */
  private next(): number {
    // The six bits before the length are zero: another byte after the preamble means it is none.
    const start = this.bytes.findIndex((byte, i) => byte === PREAMBLE && ((this.bytes[i + 1] ?? 0) & 0xFC) === 0)
    this.bytes = start === -1 ? new Uint8Array(0) : this.bytes.slice(start)

    if (this.bytes.length < HEAD) {
      return 0
    }
    const length = HEAD + (((this.bytes[1]! & 3) << 8) | this.bytes[2]!) + TAIL

    return this.bytes.length < length ? 0 : length
  }

  /**
   * Takes a frame off, or only its first byte when it is none.
   *
   * @param length its length
   * @returns the frame, or none
   */
  private take(length: number): Uint8Array[] {
    const frame = this.bytes.slice(0, length)
    const good = sound(frame) && length >= HEAD + 2 + TAIL
    this.bytes = this.bytes.slice(good ? length : 1)

    return good ? [frame] : []
  }
}

/**
 * A message as GPS_RTCM_DATA. One whose last part would be full gets an empty one after, or the vehicle would wait for the rest.
 *
 * @param frame the message
 * @param sequence the number of the message (0 to 31)
 * @returns the parts; none for a message that is too long
 */
export function rtcmParts(frame: Uint8Array, sequence: number): GpsRtcmData[] {
  const split = frame.length > PART
  const count = split ? Math.min(Math.floor(frame.length / PART) + 1, MOST_PARTS) : 1
  if (frame.length > PART * MOST_PARTS) {
    return []
  }

  return Array.from({ length: count }, (_, i) => {
    const data = frame.subarray(i * PART, (i + 1) * PART)
    const flags = (split ? 1 : 0) | (i << 1) | ((sequence & 31) << 3)

    return Object.assign(new GpsRtcmData(), {
      flags, len: data.length, data: [...data, ...Array.from({ length: PART - data.length }, () => 0)],
    })
  })
}
