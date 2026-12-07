// What is around the vehicle (Mission Planner's Proximity): how far its sensors see things, and which way.
import type { ControlOutcome, ProximityReading, VehicleState } from '@flight-deck/contract'
import { DistanceSensor, ObstacleDistance, type Received } from '@flight-deck/mavlink'
import type { VehicleLink } from './link'
import { DONE } from './outcomes'
import { Tap } from './tap'

/** How often it is told (ms). */
const TELL_MS = 200

/** How long what one sensor says holds, and what a scan says (ms). */
const [SENSOR_MS, SCAN_MS] = [3000, 1000]

/** MAV_FRAME_BODY_FRD: a scan's angles are from the vehicle's nose. */
const BODY = 12

/** The orientations of sensors that look up and down (MAV_SENSOR_ORIENTATION); those under 8 are 45° apart from the nose. */
const UPRIGHT: Readonly<Record<number, 'up' | 'down'>> = { 24: 'up', 25: 'down' }

/** How wide a sensor sees (°). */
const WIDTH = 45

/** Something seen. */
interface Seen extends ProximityReading {
  /** Until when it holds (ms). */
  until: number
}

/**
 * Which way a sensor looks.
 *
 * @param orientation its orientation
 * @returns degrees from the nose, up or down; null for another
 */
function wayOf(orientation: number): ProximityReading['way'] | null {
  return orientation < 8 ? orientation * WIDTH : UPRIGHT[orientation] ?? null
}

/**
 * What a sensor sees.
 *
 * @param said what it says
 * @returns it; none when it sees nothing
 */
function readingsOfSensor(said: DistanceSensor): ProximityReading[] {
  const way = wayOf(said.orientation)
  const inside = said.currentDistance > said.minDistance && said.currentDistance < said.maxDistance

  return way === null || !inside ? [] : [{ way, width: WIDTH, distance: said.currentDistance / 100, scan: false }]
}

/**
 * What a scan sees.
 *
 * @param said what it says
 * @param heading where the vehicle's nose points (°)
 * @returns it
 */
function readingsOfScan(said: ObstacleDistance, heading: number): ProximityReading[] {
  const width = said.increment || said.incrementF
  const from = said.angleOffset - (said.frame === BODY ? 0 : heading)

  return said.distances
    .map((distance, i) => ({ way: (from + i * width + 720) % 360, width: Math.abs(width), distance: distance / 100, scan: true }))
    .filter(({ distance }) => distance >= said.minDistance / 100 && distance <= said.maxDistance / 100)
}

/** What is around the vehicle. */
export class Proximity {
  private readonly tap: Tap
  private readonly sensors = new Map<string, Seen>()
  private scan: Seen[] = []
  private timer: NodeJS.Timeout | undefined

  /**
   * What is around the vehicle.
   *
   * @param link the link
   * @param tell hears what is around
   */
  constructor(
    private readonly link: Pick<VehicleLink, 'connection'> & { vehicle(): VehicleState },
    private readonly tell: (readings: ProximityReading[]) => void,
  ) {
    this.tap = new Tap(link, received => this.hear(received))
  }

  /**
   * Looks around, or no more.
   *
   * @param on whether to look
   * @returns done
   */
  look(on: boolean): ControlOutcome {
    clearInterval(this.timer)
    this.tap.stop()
    this.sensors.clear()
    this.scan = []

    if (on) {
      this.tap.follow()
      this.timer = setInterval(() => this.round(), TELL_MS)
    }

    return DONE
  }

  /**
   * Whether a system is the vehicle.
   *
   * @param system the system
   * @returns true when it is
   */
  private isOurs(system: number): boolean {
    return this.link.connection()?.target.system === system
  }

  /**
   * Hears a message.
   *
   * @param received the message
   */
  private hear(received: Received): void {
    const { packet: { header }, message } = received
    if (!this.isOurs(header.sysid)) {
      return
    }

    if (message instanceof DistanceSensor) {
      this.hearSensor(message, header.compid)
    } else if (message instanceof ObstacleDistance) {
      this.hearScan(message)
    }
  }

  /**
   * Hears what a sensor sees.
   *
   * @param message what it says
   * @param component what says it
   */
  private hearSensor(message: DistanceSensor, component: number): void {
    const key = `${component}.${message.id}.${message.orientation}`
    this.sensors.delete(key)
    readingsOfSensor(message).forEach(one => this.sensors.set(key, { ...one, until: Date.now() + SENSOR_MS }))
  }

  /**
   * Hears what a scan sees.
   *
   * @param message what it says
   */
  private hearScan(message: ObstacleDistance): void {
    const heading = this.link.vehicle().position?.heading ?? 0
    this.scan = readingsOfScan(message, heading).map(one => ({ ...one, until: Date.now() + SCAN_MS }))
  }

  /** Tells what is around. */
  private round(): void {
    if (this.tap.follow()) {
      this.sensors.clear()
      this.scan = []
    }
    const now = Date.now()
    this.tell([...this.sensors.values(), ...this.scan].filter(({ until }) => until > now)
      .map(({ way, width, distance, scan }) => ({ way, width, distance, scan })))
  }
}
