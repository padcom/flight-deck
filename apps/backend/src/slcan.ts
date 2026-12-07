// A CAN adapter on a serial port that speaks SLCAN: frames as lines of letters.
import type { Frame } from './dronecan'

/** What opens the bus at 1 Mbit/s: closed first, as it may be open. */
export const SLCAN_OPEN = 'C\rS8\rO\r'

/** What closes it. */
export const SLCAN_CLOSE = 'C\r'

/** What an adapter answers that did not do what it was told. */
const BELL = String.fromCodePoint(7)

/** A frame with a number of 29 bits: the number, how many bytes, the bytes; some adapters add the time. */
const LINE = /^T(?<id>[0-9a-f]{8})(?<size>[0-8])(?<data>(?:[0-9a-f]{2})*)/iu

/**
 * A frame's line.
 *
 * @param frame the frame
 * @returns the line
 */
export function slcanLine(frame: Frame): string {
  const hex = [...frame.data].map(byte => byte.toString(16).padStart(2, '0')).join('')

  return `T${(frame.id >>> 0).toString(16).padStart(8, '0')}${frame.data.length}${hex}\r`.toUpperCase()
}

/**
 * The frame of a line.
 *
 * @param line the line
 * @returns the frame, in a list; none for another line
 */
function frameOf(line: string): Frame[] {
  const groups = LINE.exec(line)?.groups
  if (groups === undefined) {
    return []
  }
  const size = Number(groups.size)
  const data = Uint8Array.from(Buffer.from(groups.data!, 'hex').subarray(0, size))

  return data.length < size ? [] : [{ id: Number.parseInt(groups.id!, 16), data }]
}

/** Finds the frames in what an adapter says. */
export class SlcanReader {
  private rest = ''

  /**
   * Takes what it said.
   *
   * @param bytes the bytes
   * @returns the frames that are whole
   */
  push(bytes: Uint8Array): Frame[] {
    const lines = (this.rest + new TextDecoder('latin1').decode(bytes)).replaceAll(BELL, '\r').split(/[\r\n]/u)
    this.rest = lines.pop()!.slice(-64)

    return lines.flatMap(line => frameOf(line))
  }
}
