// Reads a tlog (a recording of a link) into tables: the messages of the autopilots, those of the first vehicle under their own
// names and those of another under `NAME[system]`.
import {
  Heartbeat, MavAutopilot, type MavLinkData, type MavLinkPacketField, type MessageInfo, TlogReader, type TlogRecord,
  defaultRegistry,
} from '@flight-deck/mavlink'
import type { Pause } from './dataflash'
import { type FieldSpec, type Log, LogBuilder } from './table'

/** How much of a log is read at a time (bytes). */
const PART = 131_072

/** The system id of a ground station. */
const GROUND = 255

/**
 * Whether a field is a text.
 *
 * @param field the field
 * @returns true when it is
 */
const isText = (field: MavLinkPacketField): boolean => field.type.startsWith('char')

/**
 * The columns of a field: one, or one for each element of an array.
 *
 * @param field the field
 * @returns the columns
 */
function columnsOf(field: MavLinkPacketField): FieldSpec[] {
  const { source, units, length } = field
  if (isText(field)) {
    return [{ name: source, unit: '', text: true }]
  }

  return length === 0
    ? [{ name: source, unit: units, text: false }]
    : Array.from({ length }, (_, i) => ({ name: `${source}_${i + 1}`, unit: units, text: false }))
}

/**
 * The values of a message, one for each column.
 *
 * @param info the message's class
 * @param message the message
 * @returns the values
 */
function valuesOf(info: MessageInfo, message: MavLinkData): (number | string)[] {
  return info.fields.flatMap((field): (number | string)[] => {
    const value = (message as unknown as Record<string, unknown>)[field.name]
    if (isText(field)) {
      return [String(value)]
    }

    return field.length === 0 ? [Number(value)] : Array.from(value as ArrayLike<number | bigint>, Number)
  })
}

/**
 * Whether a record is an autopilot's.
 *
 * @param record the record
 * @returns true when it is
 */
const fromAutopilot = (record: TlogRecord): boolean => record.sysid !== GROUND && record.compid === 1

/**
 * Whether a message is a vehicle's heartbeat.
 *
 * @param message the message
 * @returns true when it is
 */
const isVehicle = (message: MavLinkData): boolean => message instanceof Heartbeat && message.autopilot !== MavAutopilot.INVALID

/** Puts the messages of a recording in its tables. */
class Reader {
  readonly reader = new TlogReader()
  readonly builder = new LogBuilder()
  /** When the recording begins (µs since 1970). */
  first: number | null = null
  private readonly registry = defaultRegistry()
  private vehicle: number | null = null
  private time = 0
  private last = 0

  /** Takes every record there is. */
  drain(): void {
    for (let record = this.reader.next(); record !== null; record = this.reader.next()) {
      this.take(record)
    }
  }

  /**
   * The time of a record from the first, which never goes back.
   *
   * @param record the record
   * @returns seconds
   */
  private timeOf(record: TlogRecord): number {
    this.first ??= record.timeUs
    this.last = this.last || record.timeUs
    this.time += Math.max(0, record.timeUs - this.last) / 1e6
    this.last = record.timeUs

    return this.time
  }

  /**
   * The table of a message.
   *
   * @param info the message's class
   * @param record its record
   * @param vehicle whether it says that its system is a vehicle
   * @returns the table's name
   */
  private nameOf(info: MessageInfo, record: TlogRecord, vehicle: boolean): string {
    const first = this.vehicle ?? record.sysid
    if (vehicle) {
      this.vehicle = first
    }

    return record.sysid === first ? info.name : `${info.name}[${record.sysid}]`
  }

  /**
   * Takes a record.
   *
   * @param record the record
   */
  private take(record: TlogRecord): void {
    const time = this.timeOf(record)
    const info = fromAutopilot(record) ? this.registry.get(record.msgid) : null
    if (info === null) {
      return
    }
    const message = info.decode(record.payload())
    const name = this.nameOf(info, record, isVehicle(message))
    this.builder.add(name, time, { fields: () => info.fields.flatMap(columnsOf), values: valuesOf(info, message) })
  }
}

/**
 * Reads a tlog.
 *
 * @param data the file
 * @param pause lets others run, between one part and the next
 * @returns the log
 */
export async function readTlog(data: Uint8Array, pause: Pause): Promise<Log> {
  const reader = new Reader()
  for (let at = 0; at < data.length; at += PART) {
    reader.reader.push(data.subarray(at, at + PART))
    reader.drain()
    // eslint-disable-next-line no-await-in-loop -- one part at a time
    await pause()
  }
  reader.reader.finish()
  reader.drain()
  const beginsAt = reader.first === null ? null : reader.first / 1e6

  return { kind: 'tlog', tables: reader.builder.done(), beginsAt, skipped: reader.reader.report.bytesSkipped }
}
