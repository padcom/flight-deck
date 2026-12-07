// An antenna that follows the vehicle (Mission Planner's Antenna Tracker): where it is seen from home, and how the three kinds of
// tracker are told.
import type { ControlOutcome, TrackerAxis, TrackerSetup, TrackerState, VehicleState } from '@flight-deck/contract'
import type { ByteStream } from '@flight-deck/mavlink'
import { DONE, refusal } from './outcomes'
import type { ToolPorts } from './ports'

/** The Earth's radius (m). */
const EARTH = 6_371_000

/** A place. */
interface Place { lat: number, lon: number }

/** A direction: the azimuth (° from north) and the elevation (°). */
export interface Direction { /**
                              *
                              */
  pan: number /**
               *
               */
  tilt: number
}

/**
 * Where a vehicle is seen from home.
 *
 * @param home home
 * @param at the vehicle
 * @returns the direction
 */
export function directionOf(home: Place, at: Place & { altRel: number }): Direction {
  const radians = (degrees: number): number => degrees * Math.PI / 180
  const [a, b, d] = [radians(home.lat), radians(at.lat), radians(at.lon - home.lon)]
  const y = Math.sin(d) * Math.cos(b)
  const x = Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(d)
  const h = Math.sin((b - a) / 2) ** 2 + Math.cos(a) * Math.cos(b) * Math.sin(d / 2) ** 2
  const distance = 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(h)))

  return {
    pan: (Math.atan2(y, x) * 180 / Math.PI + 360) % 360, tilt: Math.atan2(at.altRel, distance) * 180 / Math.PI,
  }
}

/**
 * An angle between -180° and 180°.
 *
 * @param angle the angle
 * @returns the same
 */
function wrapped(angle: number): number {
  return ((angle + 180) % 360 + 360) % 360 - 180
}

/**
 * The pulse that turns an axis to an angle.
 *
 * @param axis the axis
 * @param angle the angle
 * @returns the pulse (µs)
 */
function pulseOf(axis: TrackerAxis, angle: number): number {
  const half = axis.range / 2
  const held = Math.max(-half, Math.min(half, wrapped(angle - axis.trim)))

  return Math.round(axis.centre + held / axis.range * axis.pulses * (axis.reverse ? -1 : 1))
}

/**
 * A command to a Pololu Maestro.
 *
 * @param command the command
 * @param channel the servo
 * @param value its value
 * @returns the bytes
 */
function maestro(command: number, channel: number, value: number): number[] {
  return [command, channel, value & 0x7F, (value >> 7) & 0x7F]
}

/**
 * What a tracker is told as it starts.
 *
 * @param setup the tracker
 * @returns the bytes (a Maestro's speed and acceleration)
 */
export function trackerStart(setup: TrackerSetup): Uint8Array {
  const { kind, pan, tilt } = setup
  const bytes = [
    ...maestro(0x87, 0, pan.speed),
    ...maestro(0x87, 1, tilt.speed),
    ...maestro(0x89, 0, pan.accel),
    ...maestro(0x89, 1, tilt.accel),
  ]

  return Uint8Array.from(kind === 'maestro' ? bytes : [])
}

/**
 * What turns a tracker to a direction.
 *
 * @param setup the tracker
 * @param to the direction
 * @returns the bytes
 */
export function trackerBytes(setup: TrackerSetup, to: Direction): Uint8Array {
  const { kind } = setup
  const [pan, tilt] = [pulseOf(setup.pan, to.pan), pulseOf(setup.tilt, to.tilt)]
  if (kind === 'maestro') {
    return Uint8Array.from([...maestro(0x84, 1, tilt * 4), ...maestro(0x84, 0, pan * 4)])
  }
  const four = (value: number): string => `${value < 0 ? '-' : ''}${String(Math.abs(value)).padStart(4, '0')}`
  const [p, l] = kind === 'degrees' ? [Math.trunc(to.pan * 10), Math.trunc(to.tilt * 10)] : [pan, tilt]

  return new TextEncoder().encode(`!!!PAN:${four(p)},TLT:${four(l)}\n`)
}

/**
 * Whether an axis's numbers make sense.
 *
 * @param axis the axis
 * @returns true when they do: no pulse is one that could break a servo
 */
function sensible(axis: TrackerAxis): boolean {
  const pulses = [axis.centre - axis.pulses / 2, axis.centre + axis.pulses / 2].every(p => p >= 500 && p <= 2500)
  const turns = axis.range > 0 && axis.range <= 360

  return pulses && turns && [axis.speed, axis.accel].every(v => v >= 0 && v <= 255)
}

/** The tracker. */
export class Tracker {
  private run: { release: () => void, timer: NodeJS.Timeout, setup: TrackerSetup } | null = null
  private now: TrackerState = { on: false, pan: null, tilt: null }
  private opening = false

  /**
   * The tracker.
   *
   * @param ports opens its port
   * @param vehicle what is known of the vehicle
   * @param tell hears how it goes
   * @param every how often it is turned (ms)
   */
  constructor(
    private readonly ports: Pick<ToolPorts, 'open'>,
    private readonly vehicle: () => VehicleState,
    private readonly tell: (state: TrackerState) => void,
    private readonly every = 100,
  ) {}

  /**
   * Starts following the vehicle.
   *
   * @param setup the tracker
   * @returns how it went
   */
  start(setup: TrackerSetup): Promise<ControlOutcome> {
    if (this.run !== null || this.opening) {
      return Promise.resolve(refusal('tracker.reason.running'))
    }

    return [setup.pan, setup.tilt].every(axis => sensible(axis))
      ? this.open(setup)
      : Promise.resolve(refusal('tracker.reason.setup'))
  }

  /**
   * Opens the tracker's port and starts.
   *
   * @param setup the tracker
   * @returns how it went
   */
  private async open(setup: TrackerSetup): Promise<ControlOutcome> {
    this.opening = true
    const opened = await this.ports.open(setup)
    this.opening = false

    if (!opened.ok) {
      return opened
    }
    const timer = setInterval(() => void this.turn(opened.stream), this.every)
    this.run = { release: opened.release, timer, setup }
    this.set({ on: true })
    await this.write(opened.stream, trackerStart(setup))

    return DONE
  }

  /**
   * Changes the state and tells it.
   *
   * @param change what changes
   */
  private set(change: Partial<TrackerState>): void {
    this.now = { ...this.now, ...change }
    this.tell(this.now)
  }

  /**
   * Where the tracker stands, and the vehicle is.
   *
   * @returns both, as far as they are known
   */
  private seen(): { from: Place | null, position: VehicleState['position'] } {
    const { home, position } = this.vehicle()

    return { from: this.run?.setup.place ?? home, position }
  }

  /**
   * Turns the tracker to the vehicle, once home and the vehicle's place are known.
   *
   * @param stream the port
   */
  private async turn(stream: ByteStream): Promise<void> {
    const { from, position } = this.seen()

    if (from !== null && position !== null) {
      const to = directionOf(from, position)
      this.set(to)
      await this.write(stream, this.run === null ? new Uint8Array(0) : trackerBytes(this.run.setup, to))
    }
  }

  /**
   * Writes to the tracker; it stops when it cannot.
   *
   * @param stream the port
   * @param bytes the bytes
   */
  private async write(stream: ByteStream, bytes: Uint8Array): Promise<void> {
    try {
      if (bytes.length > 0) {
        await stream.write(bytes)
      }
    } catch (error) {
      this.stop()
      this.set({ reasonKey: 'ports.reason.failed', reasonParams: { why: String(error) } })
    }
  }

  /**
   * Turns the centres, while it follows.
   *
   * @param to where each points (°)
   * @param to.pan the pan's
   * @param to.tilt the tilt's
   * @returns how it went
   */
  trim({ pan, tilt }: { pan: number, tilt: number }): ControlOutcome {
    if (this.run === null) {
      return refusal('tracker.reason.off')
    }
    const { setup } = this.run
    this.run.setup = { ...setup, pan: { ...setup.pan, trim: pan }, tilt: { ...setup.tilt, trim: tilt } }

    return DONE
  }

  /**
   * Stops following it.
   *
   * @returns done
   */
  stop(): ControlOutcome {
    clearInterval(this.run?.timer)
    this.run?.release()
    this.run = null
    this.now = { on: false, pan: null, tilt: null }
    this.tell(this.now)

    return DONE
  }
}
