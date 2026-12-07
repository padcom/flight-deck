// Looks for a vehicle on this computer's serial ports, at the usual speeds: the first one that is heard.
import type { LinkTarget, SerialPortInfo } from '@flight-deck/contract'
import { Heartbeat, MavAutopilot, MavLinkConnection, MavType } from '@flight-deck/mavlink'
import type { StreamOpener } from './link'

/** The speeds, the usual first: USB's, the telemetry radios', then faster and slower ones. */
export const SPEEDS = [115_200, 57_600, 921_600, 460_800, 230_400, 38_400]

/** How long each is listened to (ms): more than the second between two heartbeats. */
const LISTEN_MS = 2200

/**
 * Whether a vehicle is heard at a place.
 *
 * @param open opens it
 * @param target the place
 * @param ms how long it is listened to
 * @returns true when one is
 */
async function isHeard(open: StreamOpener, target: LinkTarget, ms: number): Promise<boolean> {
  try {
    const conn = new MavLinkConnection(await open(target))
    const done = conn.run()
    const heard = await conn.waitFor(({ message: m }) => (
      m instanceof Heartbeat && m.type !== MavType.GCS && m.autopilot !== MavAutopilot.INVALID), ms)
    await conn.close()
    await done

    return heard !== null
  } catch {
    return false
  }
}

/**
 * Looks for a vehicle.
 *
 * @param open opens a port
 * @param ports the ports there are
 * @param ms how long each is listened to
 * @returns where it is, or null
 */
export async function findVehicle(
  open: StreamOpener, ports: readonly SerialPortInfo[], ms = LISTEN_MS,
): Promise<LinkTarget | null> {
  // (the ports of USB devices: the others are this computer's own, Bluetooth's and such)
  const usb = ports.filter(({ vendorId }) => vendorId !== undefined)
  const targets = SPEEDS.flatMap(baud => usb.map(({ path }) => ({ kind: 'serial', path, baud } as const)))
  for (const target of targets) {
    // eslint-disable-next-line no-await-in-loop -- one after the other: they are the same ports
    if (await isHeard(open, target, ms)) {
      return target
    }
  }

  return null
}
