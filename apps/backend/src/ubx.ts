// A u-blox GPS (M8P, F9P) as the base station of RTK, set up over its serial port with its UBX messages as Mission Planner's
// ubx_m8p.cs does: either it finds out where it is (a survey-in), or it is told. Nothing is saved in the GPS, and its speed is
// kept.
import type { RtkBase, RtkState } from '@flight-deck/contract'
import { ALL_MESSAGES, msmChoice } from './msm'

/** The bytes before a message's own, and after. */
const HEAD = 6
const TAIL = 2

/** The longest message that is waited for. */
const LONGEST = 1024

/** The messages, by class and id. */
const CFG_PRT = [0x06, 0x00] as const
const CFG_MSG = [0x06, 0x01] as const
const CFG_RATE = [0x06, 0x08] as const
const CFG_NAV5 = [0x06, 0x24] as const
const CFG_TMODE3 = [0x06, 0x71] as const

/** What is told once a second or less often: NAV-SVIN, and RTCM's 1005 and 1230; [class, id, every]. */
const TOLD = [[0x01, 0x3B, 1], [0xF5, 0x05, 5], [0xF5, 0xE6, 5]] as const

/** u-blox's class of RTCM's messages; a message's id is its number without the thousand. */
const RTCM = 0xF5

/** NMEA's messages (class 0xF0) that are told no more. */
const NMEA = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 13, 15]

/**
 * The checksum of a message.
 *
 * @param bytes its bytes, from its class on
 * @returns the two bytes
 */
function checksum(bytes: Uint8Array): [number, number] {
  let [a, b] = [0, 0]

  for (const byte of bytes) {
    a = (a + byte) & 255
    b = (b + a) & 255
  }

  return [a, b]
}

/**
 * A message.
 *
 * @param kind its class and id
 * @param payload what it says
 * @returns its bytes
 */
export function ubx(kind: readonly [number, number], payload: ArrayLike<number>): Uint8Array {
  const body = Uint8Array.of(...kind, payload.length & 255, payload.length >> 8, ...Array.from(payload))

  return Uint8Array.of(0xB5, 0x62, ...body, ...checksum(body))
}

/**
 * Splits a number into whole units and hundredths of one, as TMODE3 has them.
 *
 * @param hundredths the number, in hundredths
 * @returns both
 */
function split(hundredths: number): [number, number] {
  const whole = Math.trunc(hundredths / 100)

  return [whole, Math.round(hundredths - whole * 100)]
}

/**
 * Says in a CFG-TMODE3 where the base is: as latitude and longitude (1e-7 degrees) and height (cm), each with hundredths; known
 * to a centimetre.
 *
 * @param view the payload
 * @param base where
 */
function fix(view: DataView, base: RtkBase & { kind: 'fixed' }): void {
  const parts = [base.lat * 1e9, base.lon * 1e9, base.alt * 1e4].map(value => split(Math.round(value)))
  view.setUint16(2, 0x102, true)
  view.setUint32(20, 100, true)
  parts.forEach(([whole, hundredths], i) => {
    view.setInt32(4 + i * 4, whole, true)
    view.setInt8(16 + i, hundredths)
  })
}

/**
 * What CFG-TMODE3 says.
 *
 * @param base what the GPS is to be; null: no base
 * @returns the payload
 */
function tmode3(base: RtkBase | null): Uint8Array {
  const view = new DataView(new ArrayBuffer(40))

  if (base?.kind === 'survey') {
    view.setUint16(2, 1, true)
    view.setUint32(24, base.seconds, true)
    view.setUint32(28, Math.round(base.accuracy * 10_000), true)
  } else if (base !== null) {
    fix(view, base)
  }

  return new Uint8Array(view.buffer)
}

/**
 * The messages that say how the ports speak: UBX, NMEA and RTCM, over USB and over the first serial port at its speed.
 *
 * @param baud the speed
 * @returns the messages
 */
function ports(baud: number): Uint8Array[] {
  const speed = [baud & 255, (baud >> 8) & 255, (baud >> 16) & 255, 0]

  return [
    ubx(CFG_PRT, [3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x23, 0, 0x23, 0, 0, 0, 0, 0]),
    ubx(CFG_PRT, [1, 0, 0, 0, 0xD0, 8, 0, 0, ...speed, 0x23, 0, 0x23, 0, 0, 0, 0, 0]),
  ]
}

/**
 * What gives a GPS another speed: it is first woken by two letters that help it find the speed.
 *
 * @param baud the speed
 * @returns the bytes
 */
export function speedSetup(baud: number): Uint8Array {
  return Uint8Array.of(0x55, 0x55, ...ports(baud)[1]!)
}

/**
 * The messages that make a GPS a base.
 *
 * @param base what it is to be
 * @param baud its port's speed
 * @param messages what it tells of the satellites
 * @returns the messages
 */
export function baseSetup(base: RtkBase, baud: number, messages = ALL_MESSAGES): Uint8Array[] {
  const tell = (kind: number, id: number, every: number): Uint8Array => ubx(CFG_MSG, [kind, id, 0, every, 0, every, 0, 0])
  // It stands still (only that of NAV5 is set).
  const still = Object.assign(new Uint8Array(36), { 0: 1, 2: 2 })

  return [
    ...ports(baud),
    ubx(CFG_RATE, [0xE8, 3, 1, 0, 1, 0]),
    ubx(CFG_NAV5, still),
    ...NMEA.map(id => tell(0xF0, id, 0)),
    ...TOLD.map(([kind, id, every]) => tell(kind, id, every)),
    ...msmChoice(messages).map(([kind, wanted]) => tell(RTCM, kind - 1000, Number(wanted))),
    // What it was before ends first: a survey begins anew.
    ubx(CFG_TMODE3, tmode3(null)),
    ubx(CFG_TMODE3, tmode3(base)),
  ]
}

/** What a GPS said. */
export interface UbxFrame {
  /** Its class and id, as one number. */
  kind: number
  /** Its own bytes. */
  payload: Uint8Array
}

/** NAV-SVIN, and that a message was refused (ACK-NAK). */
const NAV_SVIN = 0x01_3B
const ACK_NAK = 0x05_00

/**
 * How long the message is that bytes begin with.
 *
 * @param bytes the bytes
 * @returns its length; only its head's when that is not all there, or it is no message
 */
function lengthOf(bytes: Uint8Array): number {
  const length = HEAD + (bytes[4]! | (bytes[5]! << 8)) + TAIL

  return bytes.length >= HEAD && bytes[1] === 0x62 && length <= LONGEST ? length : HEAD
}

/** Finds u-blox's messages among others. */
export class UbxSplitter {
  private bytes = new Uint8Array(0)

  /**
   * Takes bytes.
   *
   * @param chunk the bytes
   * @returns the whole messages they end
   */
  push(chunk: Uint8Array): UbxFrame[] {
    this.bytes = Uint8Array.from([...this.bytes, ...chunk])
    const found: UbxFrame[] = []

    for (let length = this.next(); length > 0; length = this.next()) {
      found.push(...this.take(length))
    }

    return found
  }

  /**
   * The length of the message the bytes begin with, after dropping those before it.
   *
   * @returns the length, or 0 when it is not all there
   */
  private next(): number {
    const start = this.bytes.indexOf(0xB5)
    this.bytes = this.bytes.slice(start === -1 ? this.bytes.length : start)

    const length = lengthOf(this.bytes)

    return this.bytes.length < length ? 0 : length
  }

  /**
   * Takes a message off, or only its first byte when it is none.
   *
   * @param length its length
   * @returns the message, or none
   */
  private take(length: number): UbxFrame[] {
    const frame = this.bytes.slice(0, length)
    const good = length >= HEAD + TAIL && checksum(frame.subarray(2, -TAIL)).every((sum, i) => frame[length - TAIL + i] === sum)
    this.bytes = this.bytes.slice(good ? length : 1)

    return good ? [{ kind: (frame[2]! << 8) | frame[3]!, payload: frame.slice(HEAD, -TAIL) }] : []
  }
}

/**
 * Whether a GPS says that it can't be a base.
 *
 * @param frame what it said
 * @returns true when it does
 */
export function refusesBase(frame: UbxFrame): boolean {
  const { kind, payload } = frame

  return kind === ACK_NAK && payload[0] === CFG_TMODE3[0] && payload[1] === CFG_TMODE3[1]
}

/**
 * How a GPS gets on finding out where it is.
 *
 * @param frame what it said
 * @returns that, or undefined when it is something else
 */
export function surveyOf(frame: UbxFrame): RtkState['survey'] {
  const { kind, payload } = frame
  if (kind !== NAV_SVIN || payload.length < 40) {
    return undefined
  }
  const view = new DataView(payload.buffer, payload.byteOffset)

  return {
    seconds: view.getUint32(8, true), accuracy: view.getUint32(28, true) / 10_000,
    valid: payload[36] === 1, active: payload[37] === 1,
  }
}
