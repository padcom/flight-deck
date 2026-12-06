// The UI's side of the frame path: it keeps the last frame the backend sent (a copy into its own buffer, no reactivity), and
// the drawing components read a vehicle's slot from it in their requestAnimationFrame loops. A frame that is not one (another
// layout, another length) is dropped.
import {
  FRAME_HEADER, FRAME_LAYOUT_VERSION, FRAME_LENGTH, FRAME_SLOTS, type FrameAttitude, type FrameHud, type FramePart,
  type FramePosition, PART_FIELDS, PART_OFFSETS, type PartValues, SLOT_FIELDS, type VehicleFrame, emptyFrame, slotBase,
} from './layout'

/**
 * Whether a message is a frame of this layout.
 *
 * @param message what arrived
 * @returns true for a frame
 */
export function isFrame(message: unknown): message is Float64Array {
  return message instanceof Float64Array && message.length === FRAME_LENGTH && message[0] === FRAME_LAYOUT_VERSION
}

/**
 * A part of a slot, or null when it has not arrived (its time is 0).
 *
 * @param frame the frame
 * @param base where the slot starts
 * @param part the part
 * @returns its values
 */
function partOf<P extends FramePart>(frame: Float64Array, base: number, part: P): PartValues[P] | null {
  const at = base + PART_OFFSETS[part]
  const fields = PART_FIELDS[part]
  if (frame[at + fields.length - 1] === 0) {
    return null
  }
  const values: Record<string, number | null> = {}
  fields.forEach((name, i) => {
    const value = frame[at + i]!
    values[name] = Number.isNaN(value) ? null : value
  })

  return values as unknown as PartValues[P]
}

/**
 * The slot of a vehicle in a frame.
 *
 * @param frame the frame
 * @param system the vehicle's system id
 * @returns where the slot starts, or -1 when the vehicle has none
 */
export function slotOf(frame: Float64Array, system: number): number {
  for (let slot = 0; slot < FRAME_SLOTS; slot += 1) {
    if (frame[slotBase(slot)] === system && system > 0) {
      return slotBase(slot)
    }
  }

  return -1
}

/**
 * A vehicle's slot of a frame, read.
 *
 * @param frame the frame
 * @param system the vehicle's system id
 * @returns its values, or null when it has no slot
 */
export function vehicleOf(frame: Float64Array, system: number): VehicleFrame | null {
  const base = slotOf(frame, system)
  if (base < 0) {
    return null
  }

  return {
    system,
    seq: frame[base + 1]!,
    at: frame[base + 2]!,
    attitude: partOf(frame, base, 'attitude') as FrameAttitude | null,
    position: partOf(frame, base, 'position') as FramePosition | null,
    hud: partOf(frame, base, 'hud') as FrameHud | null,
  }
}

/** Keeps the last frame, and reads it. */
export class FrameReader {
  private readonly frame = emptyFrame()
  private received = 0

  /**
   * Takes a frame the backend sent (anything else is dropped).
   *
   * @param message what arrived
   * @returns true when it was a frame
   */
  take(message: unknown): boolean {
    if (!isFrame(message)) {
      return false
    }
    this.frame.set(message)
    this.received += 1

    return true
  }

  /**
   * How many frames were taken: a reader that saw this number has nothing new to read.
   *
   * @returns the count
   */
  count(): number {
    return this.received
  }

  /**
   * The vehicles that have a slot.
   *
   * @returns their system ids, in slot order
   */
  systems(): number[] {
    return Array.from({ length: FRAME_SLOTS }, (_, slot) => this.frame[FRAME_HEADER + slot * SLOT_FIELDS]!).filter(s => s > 0)
  }

  /**
   * A vehicle's values.
   *
   * @param system its system id
   * @returns them, or null when it has no slot
   */
  vehicle(system: number): VehicleFrame | null {
    return vehicleOf(this.frame, system)
  }
}
