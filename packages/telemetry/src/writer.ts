// The backend's side of the frame path: it writes each vehicle's parts into its slot as the messages arrive, and takes a copy of
// the frame to send when something changed since the last one (at most FRAME_HZ times a second, as the backend's timer says).
import {
  FRAME_SLOTS, type FramePart, PART_FIELDS, PART_OFFSETS, type PartValues, SLOT_FIELDS, emptyFrame, slotBase,
} from './layout'

/**
 * A value as the frame keeps it: an unknown one (null) is NaN.
 *
 * @param value the value
 * @returns the number
 */
function numberOf(value: number | null | undefined): number {
  return value ?? Number.NaN
}

/** Writes the frame. */
export class FrameWriter {
  private readonly frame = emptyFrame()
  private readonly slots = new Map<number, number>()
  private changed = false

  /**
   * A frame with every slot free.
   *
   * @param clock the clock (ms since 1970)
   */
  constructor(private readonly clock: () => number = Date.now) {}

  /**
   * Writes a part of a vehicle's slot, giving it a slot when it has none.
   *
   * @param system the vehicle's system id (1 … 255)
   * @param part the part
   * @param values its values
   * @returns false when every slot is taken by other vehicles (nothing is written)
   */
  write<P extends FramePart>(system: number, part: P, values: PartValues[P]): boolean {
    const slot = this.slotFor(system)
    if (slot === null) {
      return false
    }
    const base = slotBase(slot)
    const at = base + PART_OFFSETS[part]
    const read = values as unknown as Readonly<Record<string, number | null>>
    PART_FIELDS[part].forEach((name, i) => {
      this.frame[at + i] = numberOf(read[name])
    })
    this.frame[base + 1]! += 1
    this.frame[base + 2] = this.clock()
    this.changed = true

    return true
  }

  /**
   * Frees a vehicle's slot.
   *
   * @param system the vehicle's system id
   */
  remove(system: number): void {
    const slot = this.slots.get(system)
    if (slot !== undefined) {
      this.slots.delete(system)
      const base = slotBase(slot)
      this.frame.fill(0, base, base + SLOT_FIELDS)
      this.changed = true
    }
  }

  /** Frees every slot. */
  clear(): void {
    [...this.slots.keys()].forEach(system => this.remove(system))
  }

  /**
   * A copy of the frame when it changed since the last one taken.
   *
   * @returns the copy, or null when nothing changed
   */
  take(): Float64Array | null {
    if (!this.changed) {
      return null
    }
    this.changed = false

    return this.frame.slice()
  }

  /**
   * The slot of a vehicle: its own, or the first free one.
   *
   * @param system the vehicle's system id
   * @returns the slot, or null when none is free
   */
  private slotFor(system: number): number | null {
    const own = this.slots.get(system)
    if (own !== undefined) {
      return own
    }
    const taken = new Set(this.slots.values())
    const free = Array.from({ length: FRAME_SLOTS }, (_, i) => i).find(i => !taken.has(i))
    if (free === undefined) {
      return null
    }
    this.slots.set(system, free)
    this.frame[slotBase(free)] = system

    return free
  }
}
