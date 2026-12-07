// Giving numbers to DroneCAN nodes that have none (dynamic node id allocation): a node says its own long number in three parts,
// each time hearing what it said so far, and with the last part which number it is given.
import { type Frame, OWN_NODE, framesOf } from './dronecan'

/** The message: its number, and its type's signature. */
const ALLOCATION = { id: 1, signature: 0x0b2a812620a11d40n }

/** The length of a node's own number, and the parts of it that come before the last. */
const LENGTH = 16
const PARTS: readonly number[] = [6, 12]

/** The numbers nodes may have; the highest are for tools. */
const HIGHEST = 125

/** How long the bus is listened to before numbers are given: those that are taken show themselves every second (ms). */
const LISTEN_MS = 2500

/** What a node without a number asks for: whether it is the first part, the number it would like, and the part. */
interface Asked { first: boolean, wanted: number, part: number[] }

/**
 * What a node without a number asks for.
 *
 * @param frame a frame
 * @returns it; null for any other frame
 */
function asked(frame: Frame): Asked | null {
  // Of nobody, not a service, and the lowest two bits of the message's number.
  if ((frame.id & 0x3ff) !== ALLOCATION.id << 8 || frame.data.length < 3) {
    return null
  }
  const head = frame.data[0]!

  return { first: (head & 1) === 1, wanted: head >> 1, part: [...frame.data.subarray(1, -1)] }
}

/** Gives numbers. */
export class CanAllocator {
  private said: number[] = []
  private readonly given = new Map<string, number>()
  private transfer = 0

  /**
   * It begins listening.
   *
   * @param taken whether a number is taken
   * @param since when it began (ms)
   */
  constructor(private readonly taken: (id: number) => boolean, private readonly since = Date.now()) {}

  /**
   * Hears a frame.
   *
   * @param frame the frame
   * @param now when (ms)
   * @returns the answer's frames; none when it is not for this
   */
  hear(frame: Frame, now: number): Frame[] {
    const ask = asked(frame)
    const late = now - this.since >= LISTEN_MS

    return ask !== null && late && this.goesOn(ask.first) ? this.answer(this.numberAfter(ask)) : []
  }

  /**
   * The number of a node that says a part of its own.
   *
   * @param ask what it says
   * @returns the number; 0 until it said all
   */
  private numberAfter(ask: Asked): number {
    this.said = [...ask.first ? [] : this.said, ...ask.part].slice(0, LENGTH)

    return this.said.length < LENGTH ? 0 : this.numberOf(this.said.join('.'), ask.wanted)
  }

  /**
   * Whether a part goes on from what was said.
   *
   * @param first whether it is the first part
   * @returns true when it does
   */
  private goesOn(first: boolean): boolean {
    return first || PARTS.includes(this.said.length)
  }

  /**
   * The number of a node.
   *
   * @param own its own long number
   * @param wanted the one it would like; 0 for any
   * @returns the number
   */
  private numberOf(own: string, wanted: number): number {
    const from = wanted === 0 ? HIGHEST : wanted
    const order = [from, ...Array.from({ length: HIGHEST }, (_, i) => HIGHEST - i)].filter(id => id <= HIGHEST)
    const used = new Set(this.given.values())
    const id = this.given.get(own) ?? order.find(one => !this.taken(one) && !used.has(one)) ?? 0
    this.given.set(own, id)

    return id
  }

  /**
   * The answer.
   *
   * @param id the number given; 0 for none yet
   * @returns its frames
   */
  private answer(id: number): Frame[] {
    this.transfer = (this.transfer + 1) & 31
    const payload = Uint8Array.from([id << 1, ...this.said])

    if (this.said.length === LENGTH) {
      this.said = []
    }

    return framesOf((30 << 24) | (ALLOCATION.id << 8) | OWN_NODE, ALLOCATION.signature, this.transfer, payload)
  }
}
