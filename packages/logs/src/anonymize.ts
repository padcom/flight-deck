// A log without where it was flown: every latitude and longitude moved by as much, and what could tell the place otherwise (raw
// GPS data, corrections, Remote ID, files, serial numbers) left out. The shape of the flight stays.
import {
  type MavLinkData, type MavLinkPacketField, type MessageInfo, TlogReader, type TlogRecord, TlogWriter, defaultRegistry,
} from '@flight-deck/mavlink'
import type { Pause } from './dataflash'

/** How far a log is moved (degrees). */
export interface Move {
  /** North. */
  lat: number
  /** East. */
  lon: number
}

/** How many bytes are done at a time. */
const PART = 1_048_576

/** The parts of a degree whole numbers count. */
const E7 = 1e7

/** The messages of a DataFlash log that are left out: raw GPS data. */
const RAW = new Set(['GRAW', 'GRXH', 'GRXS'])

/** The messages of a recording that are left out. */
const TELLING = new RegExp([
  '^GPS_RTCM_DATA$',
  '^GPS_INJECT_DATA$',
  '^OPEN_DRONE_ID_',
  '^FILE_TRANSFER_PROTOCOL$',
  '^LOG_DATA$',
  '^REMOTE_LOG_DATA_BLOCK$',
  '^AUTOPILOT_VERSION$',
].join('|'), 'u')

/** The fields that are a place by what their message is of. */
const PLACES: Readonly<Record<string, Readonly<Record<string, keyof Move>>>> = {
  MISSION_ITEM: { x: 'lat', y: 'lon' }, MISSION_ITEM_INT: { x: 'lat', y: 'lon' }, COMMAND_INT: { x: 'lat', y: 'lon' },
  COMMAND_LONG: { param5: 'lat', param6: 'lon' },
}

/** The sizes of a DataFlash log's fields. */
const SIZES: Readonly<Record<string, number>> = Object.fromEntries(
  Object.entries({ bBM: 1, hHcCg: 2, iIfeELn: 4, qQd: 8, N: 16, Za: 64 })
    .flatMap(([kinds, size]) => [...kinds].map(kind => [kind, size])),
)

/**
 * Which way a field says where something is.
 *
 * @param name its name
 * @returns 'lat', 'lon' or null
 */
function wayOf(name: string): keyof Move | null {
  if (/lat(?!e|c)/iu.test(name)) {
    return 'lat'
  }

  return /lng|lon/iu.test(name) ? 'lon' : null
}

/**
 * A latitude or longitude moved; nowhere (0) stays nowhere.
 *
 * @param value the value (degrees)
 * @param way which of them it is
 * @param move how far
 * @returns the value
 */
function moved(value: number, way: keyof Move, move: Move): number {
  if (value === 0) {
    return 0
  }
  const to = value + move[way]

  return way === 'lat' ? Math.max(-90, Math.min(90, to)) : (to + 540) % 360 - 180
}

/** A place in a message of a DataFlash log. */
interface Spot { at: number, kind: string, way: keyof Move }

/** A kind of message of a DataFlash log. */
interface Format { name: string, length: number, spots: Spot[] }

/** How a place is read and written, by its kind. */
const SPOTS: Readonly<Record<string, [(v: DataView, at: number) => number, (v: DataView, at: number, value: number) => void]>> = {
  L: [(v, at) => v.getInt32(at, true) / E7, (v, at, value) => v.setInt32(at, Math.round(value * E7), true)],
  d: [(v, at) => v.getFloat64(at, true), (v, at, value) => v.setFloat64(at, value, true)],
  f: [(v, at) => v.getFloat32(at, true), (v, at, value) => v.setFloat32(at, value, true)],
}

/**
 * A text in a log.
 *
 * @param bytes its bytes
 * @returns the text
 */
const textOf = (bytes: Uint8Array): string => [...bytes].map(byte => (byte === 0 ? '' : String.fromCodePoint(byte))).join('')

/**
 * A field of a message of a DataFlash log that is a place.
 *
 * @param at where it is in the message
 * @param kind its kind
 * @param name its name
 * @returns the place, or none
 */
function spotOf(at: number, kind: string, name: string): Spot[] {
  // (a field of kind L is always a place; of the others, those called so)
  const way = /^L|^[df](?:lat|lng|lon)$/iu.test(kind + name) ? wayOf(name) : null

  return way === null || !(kind in SPOTS) ? [] : [{ at, kind, way }]
}

/**
 * The kind of message a FMT message says.
 *
 * @param bytes the message
 * @returns its number and the kind
 */
function formatOf(bytes: Uint8Array): [type: number, format: Format] {
  const [kinds, names] = [textOf(bytes.subarray(9, 25)), textOf(bytes.subarray(25, 89)).split(',')]
  let at = 3
  const spots = [...kinds].flatMap((kind, i): Spot[] => {
    const here = at
    at += Number(SIZES[kind])

    return spotOf(here, kind, String(names[i]))
  })

  return [bytes[3]!, { name: textOf(bytes.subarray(5, 9)), length: bytes[4]!, spots }]
}

/** Goes through a DataFlash log. */
class FlashMover {
  private readonly formats = new Map<number, Format>([[128, { name: 'FMT', length: 89, spots: [] }]])
  private readonly kept: Uint8Array
  private length = 0

  /**
   * Goes through a log.
   *
   * @param data the log
   * @param move how far it is moved
   */
  constructor(private readonly data: Uint8Array, private readonly move: Move) {
    this.kept = new Uint8Array(data.length)
  }

  /**
   * Does the message at a place.
   *
   * @param at the place
   * @returns where the next is
   */
  step(at: number): number {
    const format = this.formatAt(at)
    if (format === undefined) {
      return at + 1
    }
    const bytes = this.data.slice(at, at + format.length)
    if (bytes.length === format.length && !RAW.has(format.name)) {
      this.keep(format, bytes)
    }

    return at + format.length
  }

  /**
   * The kind of the message at a place.
   *
   * @param at the place
   * @returns the kind; undefined when there is none
   */
  private formatAt(at: number): Format | undefined {
    const [first, second, type] = this.data.subarray(at, at + 3)

    return first === 0xA3 && second === 0x95 ? this.formats.get(type!) : undefined
  }

  /**
   * Keeps a message, moved.
   *
   * @param format its kind
   * @param bytes the message
   */
  private keep(format: Format, bytes: Uint8Array): void {
    if (format.name === 'FMT') {
      const [type, said] = formatOf(bytes)
      this.formats.set(type, { ...said, length: Math.max(3, said.length) })
    }
    const view = new DataView(bytes.buffer)
    for (const { at, kind, way } of format.spots) {
      const [read, write] = SPOTS[kind]!
      write(view, at, moved(read(view, at), way, this.move))
    }
    this.kept.set(bytes, this.length)
    this.length += bytes.length
  }

  /**
   * The log.
   *
   * @returns it, moved
   */
  done(): Uint8Array {
    return this.kept.slice(0, this.length)
  }
}

/**
 * A DataFlash log moved somewhere else.
 *
 * @param data the log
 * @param move how far
 * @param pause lets others run
 * @returns the log
 */
async function anonymousFlash(data: Uint8Array, move: Move, pause: Pause): Promise<Uint8Array> {
  const mover = new FlashMover(data, move)
  let next = PART
  for (let at = 0; at < data.length; at = mover.step(at)) {
    if (at > next) {
      next += PART
      // eslint-disable-next-line no-await-in-loop -- one part at a time
      await pause()
    }
  }

  return mover.done()
}

/** A field of a message that is moved: by how much one is a degree. */
interface Moving { field: MavLinkPacketField, way: keyof Move, unit: number }

/**
 * Which way a field of a message says where something is.
 *
 * @param message the message's name
 * @param field the field
 * @returns 'lat', 'lon' or null
 */
function wayIn(message: string, field: MavLinkPacketField): keyof Move | null {
  const way = PLACES[message]?.[field.source]
  if (way !== undefined) {
    return way
  }

  return field.units.startsWith('deg') ? wayOf(field.source) : null
}

/**
 * The fields of a message that say where something is.
 *
 * @param info the message
 * @returns the fields
 */
function movingOf(info: MessageInfo): Moving[] {
  return info.fields.filter(field => field.length === 0).flatMap((field): Moving[] => {
    const way = wayIn(info.name, field)

    return way === null ? [] : [{ field, way, unit: field.type === 'int32_t' ? E7 : 1 }]
  })
}

/** Goes through a recording. */
class TlogMover {
  readonly reader = new TlogReader()
  readonly writer = new TlogWriter()
  private readonly registry = defaultRegistry()
  private readonly moving = new Map<number, Moving[]>()

  /**
   * Goes through a recording.
   *
   * @param move how far it is moved
   */
  constructor(private readonly move: Move) {}

  /** Does the records there are. */
  drain(): void {
    for (let record = this.reader.next(); record !== null; record = this.reader.next()) {
      const info = this.registry.get(record.msgid)
      if (info !== null && !TELLING.test(info.name)) {
        this.take(record, info)
      }
    }
  }

  /**
   * Keeps a record, moved.
   *
   * @param record the record
   * @param info what message it is
   */
  private take(record: TlogRecord, info: MessageInfo): void {
    const fields = this.moving.get(record.msgid) ?? movingOf(info)
    this.moving.set(record.msgid, fields)

    if (fields.length === 0) {
      this.writer.add(record.timeUs, record.frame)

      return
    }
    const message = info.decode(record.payload())
    fields.forEach(field => this.turn(message, field))
    const { sysid, compid, v2 } = record
    this.writer.addMessage(record.timeUs, message, record.seq, { sysid, compid, v2 })
  }

  /**
   * Moves a field of a message, if it can be a place.
   *
   * @param message the message
   * @param moving the field
   */
  private turn(message: MavLinkData, moving: Moving): void {
    const of = message as unknown as Record<string, number>
    const degrees = of[moving.field.name]! / moving.unit
    const to = moved(degrees, moving.way, this.move) * moving.unit

    if (Math.abs(degrees) <= 180) {
      of[moving.field.name] = moving.unit === 1 ? to : Math.round(to)
    }
  }
}

/**
 * A recording moved somewhere else.
 *
 * @param data the recording
 * @param move how far
 * @param pause lets others run
 * @returns the recording
 */
async function anonymousTlog(data: Uint8Array, move: Move, pause: Pause): Promise<Uint8Array> {
  const mover = new TlogMover(move)
  for (let at = 0; at < data.length; at += PART) {
    mover.reader.push(data.subarray(at, at + PART))
    mover.drain()
    // eslint-disable-next-line no-await-in-loop -- one part at a time
    await pause()
  }
  mover.reader.finish()
  mover.drain()

  return mover.writer.bytes()
}

/**
 * A log without where it was flown.
 *
 * @param name its file's name
 * @param data the log
 * @param move how far it is moved
 * @param pause lets others run
 * @returns the log (empty when it is none)
 */
export function anonymous(name: string, data: Uint8Array, move: Move, pause: Pause): Promise<Uint8Array> {
  return (/\.r?tlog$/iu.test(name) ? anonymousTlog : anonymousFlash)(data, move, pause)
}
