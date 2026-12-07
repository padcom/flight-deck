// What a log is of, and the files that are inside it.
import { DfDecoder, type DfMessage } from '@flight-deck/vehicle'
import { paramsOf, textsOf } from './story'
import type { Log } from './table'

/** A file inside a log. */
export interface InsideFile {
  /** Its name. */
  name: string
  /** Its bytes. */
  data: Uint8Array
}

/** The message a file's parts come in, and where in it the bytes are: after the header, the name, the place and the length. */
const [FILE, BYTES] = ['FILE', 3 + 16 + 4 + 1]

/** The most a file inside a log is taken to be (a wrong place in a damaged log would make it huge). */
const MOST = 64 * 1024 * 1024

/** A part of a file. */
interface Part {
  /** Where it goes. */
  at: number
  /** Its bytes. */
  bytes: Uint8Array
}

/**
 * The part of a file a message has.
 *
 * @param message the message
 * @param data the log's file
 * @returns the part
 */
function partOf(message: DfMessage, data: Uint8Array): Part {
  const [, at, length] = message.nums
  const from = message.offset + BYTES

  return { at: at!, bytes: data.subarray(from, from + length!) }
}

/**
 * A file of its parts.
 *
 * @param parts the parts
 * @returns its bytes
 */
function joined(parts: readonly Part[]): Uint8Array {
  const all = new Uint8Array(parts.reduce((end, { at, bytes }) => Math.max(end, at + bytes.length), 0))
  parts.forEach(({ at, bytes }) => all.set(bytes, at))

  return all
}

/**
 * The files inside a DataFlash log (what the vehicle put there of its own: crash dumps, scripts, hardware definitions).
 *
 * @param data the log's file
 * @returns the files
 */
export function filesIn(data: Uint8Array): InsideFile[] {
  const decoder = new DfDecoder()
  const files = new Map<string, Part[]>()
  decoder.push(data)

  for (let message = decoder.next(); message !== null; message = decoder.next()) {
    if (message.format.name === FILE) {
      const parts = files.get(message.texts[0]!) ?? []
      files.set(message.texts[0]!, parts)
      parts.push(partOf(message, data))
    }
  }

  return [...files].map(([name, parts]) => ({ name, data: joined(parts.filter(({ at }) => at < MOST)) }))
}

/** The names of the firmwares, as a log's messages have them. */
const FIRMWARES = /\b(?:Ardu(?:Copter|Plane|Rover|Sub)|AntennaTracker|Blimp)\b/u

/**
 * The firmware of a log's vehicle.
 *
 * @param log the log
 * @returns its name
 */
function firmwareOf(log: Log): string {
  const [name = 'Unknown'] = FIRMWARES.exec(textsOf(log).map(one => one.text).join(' ')) ?? []

  return name.replace('Ardu', '')
}

/**
 * The folder a log belongs in: of simulated ones, of each kind of vehicle, and of each vehicle.
 *
 * @param log the log
 * @returns the folder
 */
export function folderOf(log: Log): string {
  const params = paramsOf(log)
  const system = params.get('MAV_SYSID') ?? params.get('SYSID_THISMAV')
  const simulated = ['SIM', 'SIMSTATE'].some(name => log.tables.has(name))

  return [...simulated ? ['Simulated'] : [], firmwareOf(log), ...system === undefined ? [] : [String(system)]].join('/')
}
