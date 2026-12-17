// What came on a link while no vehicle was heard, so the user is told why rather than only that: nothing; text (a flight
// controller's console as it starts, or one stuck starting); bytes that are neither (a wrong baud rate, another protocol); or
// MAVLink from no vehicle. Pure.
import type { LinkHeard } from '@flight-deck/contract'

/** How many of the last bytes are kept to be looked at. */
const KEPT = 2048

/** How much of what came must be text for it to be text. */
const TEXT_SHARE = 0.8

/** How many of the last lines of text are told, and how long each may be. */
const LINES = 3

const LINE_LENGTH = 80

/**
 * Whether a byte is of text: a printable ASCII character, a tab or an end of line.
 *
 * @param byte the byte
 * @returns true when it is
 */
const isText = (byte: number): boolean => (byte >= 0x20 && byte < 0x7F) || [0x09, 0x0A, 0x0D].includes(byte)

/**
 * The last lines of a text, each made short and plain.
 *
 * @param bytes the text's bytes
 * @returns the lines
 */
function lastLines(bytes: Uint8Array): string[] {
  const text = new TextDecoder('latin1').decode(bytes.filter(isText))

  return text.split(/\r?\n|\r/u).map(line => line.trim()).filter(line => line !== '').slice(-LINES)
    .map(line => (line.length > LINE_LENGTH ? `${line.slice(0, LINE_LENGTH - 1)}…` : line))
}

/**
 * Bytes that held no MAVLink: text, or neither.
 *
 * @param sample the last bytes that came
 * @param bytes how many came in all
 * @returns what they were
 */
function unframed(sample: Uint8Array, bytes: number): LinkHeard {
  const text = sample.filter(isText).length >= sample.length * TEXT_SHARE

  return text ? { kind: 'text', bytes, lines: lastLines(sample) } : { kind: 'noise', bytes, lines: [] }
}

/**
 * What came, as the user is told it.
 *
 * @param sample the last bytes that came
 * @param bytes how many came in all
 * @param frames how many MAVLink messages were read from them
 * @returns what it was
 */
export function heardOf(sample: Uint8Array, bytes: number, frames: number): LinkHeard {
  if (frames > 0) {
    return { kind: 'mavlink', bytes, lines: [] }
  }

  return bytes === 0 ? { kind: 'nothing', bytes, lines: [] } : unframed(sample, bytes)
}

/** What comes on a link, noted while a vehicle is waited for. */
export class Heard {
  private sample = new Uint8Array(0)
  private bytes = 0
  private frames = 0

  /**
   * Notes bytes that came.
   *
   * @param chunk the bytes
   */
  take(chunk: Uint8Array): void {
    this.bytes += chunk.length
    const both = new Uint8Array(this.sample.length + chunk.length)
    both.set(this.sample)
    both.set(chunk, this.sample.length)
    this.sample = both.slice(-KEPT)
  }

  /** Notes a MAVLink message read. */
  frame(): void {
    this.frames += 1
  }

  /**
   * What came.
   *
   * @returns it
   */
  now(): LinkHeard {
    return heardOf(this.sample, this.bytes, this.frames)
  }
}

/** A connection no vehicle was heard on: what came instead. */
export class NotHeardError extends Error {
  /**
   * The error.
   *
   * @param heard what came
   */
  constructor(readonly heard: LinkHeard) {
    super('No vehicle was heard')
  }
}
