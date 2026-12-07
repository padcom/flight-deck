// Reads a DataFlash log (`.bin`) into tables.
import { DfDecoder, type DfField, type DfFormat, type DfMessage, isTextKind } from '@flight-deck/vehicle'
import { Batches } from './batches'
import { type FieldSpec, type Log, LogBuilder, columnOf } from './table'

/** Lets others run, between one part of a log and the next. */
export type Pause = () => Promise<void>

/** How much of a log is read at a time (bytes). */
const PART = 131_072

/** The field character of an array, which has no single value. */
const ARRAY = 'a'.charCodeAt(0)

/** The unit that marks the field which says which of several (the second IMU) a message is of. */
const INSTANCE = 'instance'

/** The messages that are about the others. */
const ABOUT = new Set(['FMT', 'FMTU', 'UNIT', 'MULT'])

/** The seconds from 1970 to the beginning of GPS time, and those GPS time is ahead of UTC. */
const GPS_EPOCH = 315_964_800

const LEAP = 18

const WEEK = 604_800

/** What is known of a format. */
interface Shape {
  /** The fields that have a value, by their place in the format. */
  places: number[]
  /** The factor of each. */
  factors: number[]
  /** The field that says which of several, or -1. */
  instance: number
}

/**
 * What is known of a format: worked out with its first message, for its units come after it is defined.
 *
 * @param decoder the decoder
 * @param format the format
 * @returns what is known
 */
function shapeOf(decoder: DfDecoder, format: DfFormat): Shape {
  const places = format.fields.flatMap((field, i) => (field.kind === ARRAY ? [] : [i]))
  const scaled = (field: DfField, i: number): boolean => field.scale !== 1 || i === format.timeField
  const factor = (field: DfField, i: number): number => (scaled(field, i) ? 1 : decoder.tables.multOf(field))

  return {
    places,
    factors: places.map(i => factor(format.fields[i]!, i)),
    instance: format.fields.findIndex(field => decoder.tables.unitOf(field) === INSTANCE),
  }
}

/**
 * The fields of a format.
 *
 * @param decoder the decoder
 * @param format the format
 * @param shape what is known of it
 * @returns the fields
 */
function fieldsOf(decoder: DfDecoder, format: DfFormat, shape: Shape): FieldSpec[] {
  return shape.places.map(i => {
    const field = format.fields[i]!

    return { name: field.name, unit: i === format.timeField ? '' : decoder.tables.unitOf(field), text: isTextKind(field.kind) }
  })
}

/** Puts the messages of a log in its tables. */
export class Reader {
  readonly decoder = new DfDecoder()
  readonly builder = new LogBuilder()
  private readonly batches = new Batches(this.builder)
  private readonly shapes = new Map<DfFormat, Shape>()
  private first: number | null = null
  private time = 0

  /** Takes every message there is. */
  drain(): void {
    for (let message = this.decoder.next(); message !== null; message = this.decoder.next()) {
      this.take(message)
      this.batches.take(message, this.first ?? 0)
    }
  }

  /**
   * When the log begins, by the GPS.
   *
   * @param log the log
   * @returns seconds since 1970, or null when the GPS never knew
   */
  static beginning(log: Pick<Log, 'tables'>): number | null {
    const week = columnOf(log, 'GPS', 'GWk')
    const ms = columnOf(log, 'GPS', 'GMS')
    if (week === null || ms === null) {
      return null
    }
    const at = week.column.values.findIndex(value => value > 1000)

    return at < 0 ? null : GPS_EPOCH + week.column.values[at]! * WEEK + ms.column.values[at]! / 1000 - LEAP - week.table.time[at]!
  }

  /**
   * The time of a message (that of the one before for a message with none), from the first that has one.
   *
   * @param message the message
   * @returns seconds
   */
  private timeOf(message: DfMessage): number {
    const us = message.timeUs()
    if (us >= 0) {
      this.first ??= us
      this.time = (us - this.first) / 1e6
    }

    return this.time
  }

  /**
   * Takes a message.
   *
   * @param message the message
   */
  private take(message: DfMessage): void {
    const { format } = message
    if (ABOUT.has(format.name)) {
      return
    }
    const shape = this.shapes.get(format) ?? shapeOf(this.decoder, format)
    this.shapes.set(format, shape)
    const name = shape.instance < 0 ? format.name : `${format.name}[${message.nums[shape.instance]}]`
    this.builder.add(name, this.timeOf(message), {
      fields: () => fieldsOf(this.decoder, format, shape),
      values: shape.places.map((i, n) => (
        isTextKind(format.fields[i]!.kind) ? message.texts[i]! : message.nums[i]! * shape.factors[n]!)),
    })
  }
}

/**
 * Reads a DataFlash log.
 *
 * @param data the file
 * @param pause lets others run, between one part and the next
 * @returns the log
 */
export async function readDataFlash(data: Uint8Array, pause: Pause): Promise<Log> {
  const reader = new Reader()
  for (let at = 0; at < data.length; at += PART) {
    reader.decoder.push(data.subarray(at, at + PART))
    reader.drain()
    // eslint-disable-next-line no-await-in-loop -- one part at a time
    await pause()
  }
  reader.decoder.finish()
  const tables = reader.builder.done()

  return { kind: 'dataflash', tables, beginsAt: Reader.beginning({ tables }), skipped: reader.decoder.problems.skipped }
}
