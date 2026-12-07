// Looks for a vehicle on this computer's serial ports, at the usual speeds, and among the links the network tells of: the first
// one that is heard.
import type { LinkTarget, SerialPortInfo } from '@flight-deck/contract'
import { Heartbeat, MavAutopilot, MavLinkConnection, MavType } from '@flight-deck/mavlink'
import type { StreamOpener } from './link'
import { askNetwork } from './mdns'

/** The speeds, the usual first: USB's, the telemetry radios', then faster and slower ones. */
export const SPEEDS = [115_200, 57_600, 921_600, 460_800, 230_400, 38_400]

/**
 * Lets a vehicle that waits to hear a ground station hear one.
 *
 * @param conn the connection
 * @param target what it is to
 */
async function greet(conn: MavLinkConnection, target: LinkTarget): Promise<void> {
  if (target.kind === 'udpout') {
    await conn.send(Object.assign(new Heartbeat(), { type: MavType.GCS, autopilot: MavAutopilot.INVALID }))
  }
}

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
    await greet(conn, target)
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
 * The first of some links a vehicle is heard on.
 *
 * @param open opens a link
 * @param targets the links
 * @param ms how long each is listened to
 * @returns the link, or null
 */
async function firstHeard(open: StreamOpener, targets: readonly LinkTarget[], ms: number): Promise<LinkTarget | null> {
  for (const target of targets) {
    // eslint-disable-next-line no-await-in-loop -- one after the other: they are the same ports
    if (await isHeard(open, target, ms)) {
      return target
    }
  }

  return null
}

/**
 * Looks for a vehicle.
 *
 * @param open opens a link
 * @param ports the serial ports
 * @param ms how long each is listened to
 * @param network the links the network tells of, asked once none is heard on the ports
 * @returns where the vehicle is, or null
 */
export async function findVehicle(
  open: StreamOpener, ports: readonly SerialPortInfo[], ms = LISTEN_MS, network: () => Promise<LinkTarget[]> = askNetwork,
): Promise<LinkTarget | null> {
  // (the ports of USB devices: the others are this computer's own, Bluetooth's and such)
  const usb = ports.filter(({ vendorId }) => vendorId !== undefined)
  const serial = SPEEDS.flatMap(baud => usb.map(({ path }) => ({ kind: 'serial', path, baud } as const)))

  return await firstHeard(open, serial, ms) ?? firstHeard(open, await network(), ms)
}
