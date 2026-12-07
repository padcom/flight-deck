// The batches of samples an IMU takes at its full rate (INS_LOG_BAT_MASK): a header (ISBH) and parts of 32 samples (ISBD), put in
// tables of their own (`ISBACC[0]`, `ISBGYR[0]`) with a row for each sample, at the time it was taken.
import type { DfMessage } from '@flight-deck/vehicle'
import type { LogBuilder } from './table'

/** A batch that is being read. */
interface Batch {
  /** Its number. */
  id: number
  /** The table its samples go to. */
  table: string
  /** The unit of its samples. */
  unit: string
  /** What its samples are divided by. */
  divisor: number
  /** When its first sample was taken (µs since the start). */
  beganUs: number
  /** The time between two samples (µs). */
  stepUs: number
}

/** The axes. */
const AXES = ['x', 'y', 'z']

/** The samples of a part. */
const PART = 32

/** The tables and units of the sensors, by the header's type. */
const SENSORS = [['ISBACC', 'm/s/s'], ['ISBGYR', 'rad/s']] as const

/**
 * Reads the header of a batch.
 *
 * @param message the header
 * @returns the batch, or null when it makes no sense
 */
function batchOf(message: DfMessage): Batch | null {
  const of = (name: string): number => message.num(name) ?? Number.NaN
  const sensor = SENSORS[of('type')]
  const [divisor, rate] = [of('mul'), of('smp_rate')]
  if (sensor === undefined || !(divisor > 0 && rate > 0)) {
    return null
  }

  return {
    id: of('N'), table: `${sensor[0]}[${of('instance')}]`, unit: sensor[1], divisor, beganUs: of('SampleUS'), stepUs: 1e6 / rate,
  }
}

/** Puts the batches of a log in its tables. */
export class Batches {
  private batch: Batch | null = null

  /**
   * The batches.
   *
   * @param builder builds the tables
   */
  constructor(private readonly builder: LogBuilder) {}

  /**
   * Takes a message, whatever it is.
   *
   * @param message the message
   * @param firstUs when the log begins (µs since the start)
   */
  take(message: DfMessage, firstUs: number): void {
    const { name } = message.format
    if (name === 'ISBH') {
      this.batch = batchOf(message)
    } else if (name === 'ISBD' && this.batch !== null) {
      this.part(this.batch, message, firstUs)
    }
  }

  /**
   * Takes a part of a batch.
   *
   * @param batch the batch
   * @param message the part
   * @param firstUs when the log begins
   */
  private part(batch: Batch, message: DfMessage, firstUs: number): void {
    if (message.num('N') !== batch.id) {
      return
    }
    const lists = AXES.map(axis => message.list(axis) ?? [])
    const beganUs = batch.beganUs + message.num('seqno')! * PART * batch.stepUs - firstUs
    lists[0]!.forEach((_, i) => this.builder.add(batch.table, (beganUs + i * batch.stepUs) / 1e6, {
      fields: () => AXES.map(name => ({ name, unit: batch.unit, text: false })),
      values: lists.map(list => list[i]! / batch.divisor),
    }))
  }
}
