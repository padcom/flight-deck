// What is said on a CAN bus (Mission Planner's DroneCAN Inspector): every message of every node, how often, and what it says; and
// the words nodes log.
import type { CanLog, CanMessage } from '@flight-deck/contract'
import { linesOf, messageName, readMessage } from './dsdl'
import type { Frame } from './dronecan'

/** The message of the words nodes log. */
const LOG = 16_383

/** The bits of a frame's last byte: whether it is the first of its message, the last, and one that alternates. */
const [FIRST, LAST, TOGGLE] = [0x80, 0x40, 0x20]

/** How often what was heard is told (ms). */
const TELL_MS = 500

/** A message that is coming in. */
interface Coming { tail: number, bytes: number[] }

/** A message kept. */
interface Kept { source: number, id: number, count: number, before: number, payload: Uint8Array }

/** Who hears what. */
export interface CanEars {
  /** What is said, when it is looked at. */
  messages(list: CanMessage[]): void
  /** What a node logs. */
  log(log: CanLog): void
}

/** What message a frame is of: who says it, and its number. */
interface Head { source: number, id: number }

/**
 * What a frame is of.
 *
 * @param id the frame's number
 * @returns the message's number and who says it; null for a request or an answer, or one who has no number yet
 */
function headOf(id: number): Head | null {
  const source = id & 0x7F

  return (id & 0x80) !== 0 || source === 0 ? null : { source, id: (id >> 8) & 0xFFFF }
}

/**
 * The words a node logs.
 *
 * @param node the node
 * @param payload the message's bytes
 * @returns the words
 */
function logOf(node: number, payload: Uint8Array): CanLog {
  const said = new Map(linesOf(readMessage(LOG, payload) ?? {}))
  const [level, source, text] = ['level.value', 'source', 'text'].map(name => said.get(name) ?? '')

  return { node, level: Number(level), source: source!, text: text! }
}

/** What is said. */
export class CanInspector {
  private readonly coming = new Map<number, Coming>()
  private readonly kept = new Map<string, Kept>()
  private timer: NodeJS.Timeout | null = null

  /**
   * An inspector.
   *
   * @param ears who hears
   * @param every how often what was heard is told (ms)
   */
  constructor(private readonly ears: CanEars, private readonly every = TELL_MS) {}

  /**
   * Looks, or looks no more.
   *
   * @param on whether it looks
   */
  look(on: boolean): void {
    clearInterval(this.timer ?? undefined)
    this.timer = on ? setInterval(() => this.tell(), this.every) : null
  }

  /** Forgets all. */
  clear(): void {
    this.coming.clear()
    this.kept.clear()
  }

  /** Tells what was heard. */
  private tell(): void {
    const list = [...this.kept.values()].map(one => this.told(one))
    this.ears.messages(list.sort((a, b) => a.source - b.source || a.name.localeCompare(b.name, 'en')))
  }

  /**
   * A message as it is told.
   *
   * @param one the message
   * @returns it
   */
  private told(one: Kept): CanMessage {
    const { source, id, count, payload } = one
    const value = readMessage(id, payload)
    const rate = (count - one.before) * 1000 / this.every
    one.before = count
    const hex = [...payload].map(byte => byte.toString(16).padStart(2, '0')).join(' ')

    return { source, id, name: messageName(id) ?? String(id), count, rate, fields: value === null ? [['', hex]] : linesOf(value) }
  }

  /**
   * Hears a frame.
   *
   * @param frame the frame
   */
  hear(frame: Frame): void {
    const head = headOf(frame.id)
    const payload = head === null ? null : this.join(frame)
    if (payload !== null) {
      this.take(head!, payload)
    }
  }

  /**
   * Takes a message.
   *
   * @param head what message it is, and who says it
   * @param payload its bytes
   */
  private take(head: Head, payload: Uint8Array): void {
    const key = `${head.source}.${head.id}`
    const { count, before } = this.kept.get(key) ?? { count: 0, before: 0 }
    this.kept.set(key, { ...head, count: count + 1, before, payload })

    if (head.id === LOG) {
      this.ears.log(logOf(head.source, payload))
    }
  }

  /**
   * Adds a frame to its message.
   *
   * @param frame the frame
   * @returns the message's bytes, once it is whole
   */
  private join(frame: Frame): Uint8Array | null {
    const tail = Number(frame.data.at(-1))
    const now = this.before(frame.id, tail)
    this.coming.delete(frame.id)

    return now === null ? null : this.added(frame.id, tail, [...now, ...frame.data.subarray(0, -1)])
  }

  /**
   * Adds bytes to a message.
   *
   * @param id its frames' number
   * @param tail the last byte of the frame
   * @param bytes all its bytes so far
   * @returns the message's bytes, once it is whole: one of several frames begins with a checksum
   */
  private added(id: number, tail: number, bytes: number[]): Uint8Array | null {
    if ((tail & LAST) !== 0) {
      return Uint8Array.from((tail & FIRST) === 0 ? bytes.slice(2) : bytes)
    }
    this.coming.set(id, { tail, bytes })

    return null
  }

  /**
   * What came of a message before a frame.
   *
   * @param id the frame's number
   * @param tail the frame's last byte
   * @returns the bytes, or null when the frame does not go on from them: the frames of a message alternate in one bit
   */
  private before(id: number, tail: number): number[] | null {
    const begun = { tail: tail ^ TOGGLE, bytes: [] }
    const now = (tail & FIRST) === 0 ? this.coming.get(id) : begun

    return now !== undefined && ((now.tail ^ tail) & (TOGGLE | 31)) === TOGGLE ? now.bytes : null
  }
}
