// A vehicle's mission, fences or rally points as ArduPilot's file of them (@MISSION/mission.dat, libraries/AP_Filesystem's
// AP_Filesystem_Mission): written at once by MAVLink FTP, which is faster than item by item.
import type { MissionKind } from '@flight-deck/contract'
import { MavMissionType } from '@flight-deck/mavlink'
import type { MissionEntry } from '@flight-deck/vehicle'

/** How the file begins. */
const [MAGIC, HEADER] = [0x763D, 10]

/** How large an item is. */
const ITEM = 38

/** The file's types. */
const TYPES: Readonly<Record<MissionKind, number>> = {
  mission: MavMissionType.MISSION, fence: MavMissionType.FENCE, rally: MavMissionType.RALLY,
}

/**
 * Where the file is.
 *
 * @param kind of what
 * @returns the path
 */
export function missionPath(kind: MissionKind): string {
  return `@MISSION/${kind}.dat`
}

/**
 * The file (its items are MISSION_ITEM_INT).
 *
 * @param entries the items
 * @param kind of what they are
 * @returns the file
 */
export function missionFile(entries: readonly MissionEntry[], kind: MissionKind): Uint8Array {
  const view = new DataView(new ArrayBuffer(HEADER + entries.length * ITEM))
  const header = [MAGIC, TYPES[kind], 0, 0, entries.length]
  header.forEach((value, i) => view.setUint16(i * 2, value, true))
  entries.forEach((entry, seq) => {
    const at = HEADER + seq * ITEM
    const floats = [entry.param1, entry.param2, entry.param3, entry.param4]
    floats.forEach((value, i) => view.setFloat32(at + i * 4, value, true))
    view.setInt32(at + 16, Math.round(entry.x), true)
    view.setInt32(at + 20, Math.round(entry.y), true)
    view.setFloat32(at + 24, entry.z, true)
    view.setUint16(at + 28, seq, true)
    view.setUint16(at + 30, entry.command, true)
    const bytes = [0, 0, entry.frame, 0, entry.autocontinue, TYPES[kind]]
    bytes.forEach((value, i) => view.setUint8(at + 32 + i, value))
  })

  return new Uint8Array(view.buffer)
}
