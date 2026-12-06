// The frame of the frame path (docs/ELECTRON-UI.md, "Telemetry: two paths"): the latest attitude, position and HUD values of
// each vehicle, as one Float64Array the backend sends whole and the UI reads in its requestAnimationFrame loops, with no
// reactivity on the way. A frame is a header and `FRAME_SLOTS` slots of `SLOT_FIELDS` numbers each:
//
//   [0] FRAME_LAYOUT_VERSION   [1] FRAME_SLOTS
//   slot s at 2 + s * SLOT_FIELDS:
//     +0 system id (0: the slot is free)   +1 sequence number (one more at every write)   +2 when last written (ms)
//     +3 attitude: roll, pitch, yaw (deg), roll, pitch and yaw speed (deg/s), when it arrived (ms)
//     +10 position: lat, lon (deg), altitude above mean sea level and above home (m), velocity north, east, down (m/s),
//         heading (deg; NaN when unknown), when it arrived (ms)
//     +19 HUD: airspeed, ground speed, climb (m/s), throttle (%), heading (deg), when it arrived (ms)
//
// A part that has not arrived has its time 0. Times are the backend's clock, ms since 1970 (it runs on the same machine).

/** The version of the layout: a reader drops a frame of another. */
export const FRAME_LAYOUT_VERSION = 1

/** How many vehicles a frame holds (the budget names four at 50 Hz; a swarm view may want more). */
export const FRAME_SLOTS = 8

/** How often the backend sends the frame at most (a screen's rate: a faster one would only be dropped by the UI). */
export const FRAME_HZ = 60

/** The numbers of the attitude part, in order. */
export const ATTITUDE_FIELDS = ['roll', 'pitch', 'yaw', 'rollSpeed', 'pitchSpeed', 'yawSpeed', 'at'] as const

/** The numbers of the position part, in order. */
export const POSITION_FIELDS = ['lat', 'lon', 'altMsl', 'altRel', 'vn', 've', 'vd', 'heading', 'at'] as const

/** The numbers of the HUD part, in order. */
export const HUD_FIELDS = ['airspeed', 'groundspeed', 'climb', 'throttle', 'heading', 'at'] as const

/** The parts of a slot. */
export type FramePart = 'attitude' | 'position' | 'hud'

/** The numbers of each part, in order. */
export const PART_FIELDS: Readonly<Record<FramePart, readonly string[]>> = {
  attitude: ATTITUDE_FIELDS, position: POSITION_FIELDS, hud: HUD_FIELDS,
}

/** Where each part starts in its slot. */
export const PART_OFFSETS: Readonly<Record<FramePart, number>> = { attitude: 3, position: 10, hud: 19 }

/** The numbers of a slot. */
export const SLOT_FIELDS = 25

/** The numbers before the first slot. */
export const FRAME_HEADER = 2

/** The numbers of a frame. */
export const FRAME_LENGTH = FRAME_HEADER + FRAME_SLOTS * SLOT_FIELDS

/** Roll, pitch and yaw (degrees) and their speeds (degrees per second), and when they arrived (ms). */
export type FrameAttitude = Record<typeof ATTITUDE_FIELDS[number], number>

/** Where the vehicle is and how it moves (degrees, metres, metres per second), and when it arrived (ms). */
export type FramePosition = Record<Exclude<typeof POSITION_FIELDS[number], 'heading'>, number> & {
  /** Heading (degrees), or null when unknown. */
  heading: number | null
}

/** What a HUD shows besides the attitude (metres per second, percent, degrees), and when it arrived (ms). */
export type FrameHud = Record<typeof HUD_FIELDS[number], number>

/** The values of each part. */
export interface PartValues {
  /** The attitude. */
  attitude: FrameAttitude
  /** The position. */
  position: FramePosition
  /** The HUD's values. */
  hud: FrameHud
}

/** One vehicle's slot, read. */
export interface VehicleFrame {
  /** Its system id. */
  system: number
  /** One more at every write: a reader that saw this number has nothing new to draw. */
  seq: number
  /** When it was last written (ms). */
  at: number
  /** The attitude, or null before it arrived. */
  attitude: FrameAttitude | null
  /** The position, or null before it arrived. */
  position: FramePosition | null
  /** The HUD's values, or null before they arrived. */
  hud: FrameHud | null
}

/**
 * Where a slot starts in the frame.
 *
 * @param slot the slot (0 …)
 * @returns its first number's index
 */
export function slotBase(slot: number): number {
  return FRAME_HEADER + slot * SLOT_FIELDS
}

/**
 * An empty frame: the header, every slot free.
 *
 * @returns the frame
 */
export function emptyFrame(): Float64Array {
  const frame = new Float64Array(FRAME_LENGTH)
  frame[0] = FRAME_LAYOUT_VERSION
  frame[1] = FRAME_SLOTS

  return frame
}
