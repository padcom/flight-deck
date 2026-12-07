// The mission's items as the vehicle has them (MISSION_ITEM_INT) and back. The vehicle's item 0 is its home and is not one of
// the mission's: the first item here is the vehicle's item 1.
import { definitionOf } from './catalog'
import { FRAME_ABOVE_HOME, FRAME_ABSOLUTE, FRAME_TERRAIN, type PlanItem } from './model'

/** An item as it is on the wire. A parameter that is null is a NaN there (not given). */
export interface WireItem {
  /** MAV_CMD. */
  command: number
  /** MAV_FRAME. */
  frame: number
  /** The first parameter. */
  p1: number | null
  /** The second. */
  p2: number | null
  /** The third. */
  p3: number | null
  /** The fourth. */
  p4: number | null
  /** The latitude in degrees times 1e7, in a global frame; else what the command takes. */
  x: number
  /** The longitude in degrees times 1e7, in a global frame; else what the command takes. */
  y: number
  /** The altitude (m, in the frame). */
  z: number
  /** Whether the vehicle goes on to the next item by itself. */
  autocontinue: boolean
}

/** An item without the name the editor gives it. */
export type BareItem = Omit<PlanItem, 'id'>

/** The frames with another name for the same thing (MAV_FRAME_GLOBAL_INT and its kin). */
const SAME_FRAME: Readonly<Record<number, number>> = { 5: FRAME_ABSOLUTE, 6: FRAME_ABOVE_HOME, 11: FRAME_TERRAIN }

/**
 * A frame by its usual name.
 *
 * @param frame the MAV_FRAME
 * @returns the frame
 */
export function usualFrame(frame: number): number {
  return SAME_FRAME[frame] ?? frame
}

/**
 * What a place of an item is multiplied by on the wire: 1e7 for degrees, and 1 for the numbers a command without a place keeps
 * there.
 *
 * @param command the command
 * @param frame the frame
 * @returns the scale
 */
function scaleOf(command: number, frame: number): number {
  const degrees = [FRAME_ABSOLUTE, FRAME_ABOVE_HOME, FRAME_TERRAIN].includes(frame)

  return degrees && definitionOf(command).place !== 'none' ? 1e7 : 1
}

/** An item's place and altitude, as plain numbers: 0 for what is not given. */
export interface Placed {
  /** The latitude. */
  lat: number
  /** The longitude. */
  lon: number
  /** The altitude. */
  alt: number
}

/**
 * An item's place and altitude as the editor has them: a place of 0, 0 is none, and so is an altitude of 0 of a command that
 * has none.
 *
 * @param command the MAV_CMD
 * @param at the place and altitude
 * @returns them
 */
export function placeFields(command: number, at: Placed): Pick<PlanItem, 'lat' | 'lon' | 'alt'> {
  const { lat, lon, alt } = at
  const place = Math.hypot(lat, lon) === 0 ? { lat: null, lon: null } : { lat, lon }

  return { ...place, alt: definitionOf(command).altitude ? alt : alt || null }
}

/**
 * An item read from the vehicle.
 *
 * @param wire the item as the vehicle has it
 * @returns the item
 */
export function fromWire(wire: WireItem): BareItem {
  const { command, p1, p2, p3, p4, x, y, z, autocontinue } = wire
  const frame = usualFrame(wire.frame)
  const scale = scaleOf(command, frame)

  return {
    command, frame, p1, p2, p3, p4, autocontinue, ...placeFields(command, { lat: x / scale, lon: y / scale, alt: z }),
  }
}

/**
 * An item as the vehicle takes it.
 *
 * @param item the item
 * @returns the item on the wire
 */
export function toWire(item: BareItem): WireItem {
  const { command, frame, p1, p2, p3, p4, autocontinue } = item
  const scale = scaleOf(command, frame)
  const whole = (value: number | null): number => Math.round((value ?? 0) * scale)

  return { command, frame, p1, p2, p3, p4, x: whole(item.lat), y: whole(item.lon), z: item.alt ?? 0, autocontinue }
}
