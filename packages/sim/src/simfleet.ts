// Several simulated vehicles on one link, as a ground station sees a swarm on one radio: each SimulatedAutopilot on its own
// memory stream, with its own system id (1, 2, …) and its own place (a little east of the one before), behind a MavLinkRouter
// that is the stream the ground station reads and writes. A request for one vehicle goes down its stream only.
import { type ByteStream, MavLinkRouter, MemoryStream } from '@flight-deck/mavlink'
import { type SimParam, SimulatedAutopilot, defaultSimParams } from './simulator'

/** How far east each vehicle starts from the one before (degrees × 1e7: about 70 m at 52° north). */
export const FLEET_SPACING_E7 = 10_000

/** Simulated vehicles behind a router. */
export class SimulatedFleet {
  /** The vehicles, system 1 first. */
  readonly vehicles: readonly SimulatedAutopilot[]
  private readonly router = new MavLinkRouter()

  /**
   * The vehicles, not started.
   *
   * @param count how many (at least 1)
   * @param params makes each vehicle's parameters (default: the simulator's)
   */
  constructor(count: number, private readonly params: () => SimParam[] = defaultSimParams) {
    this.vehicles = Array.from({ length: Math.max(1, count) }, (_, i) => this.add(i))
  }

  /**
   * The ground station's end: the router.
   *
   * @returns the stream
   */
  stream(): ByteStream {
    return this.router
  }

  /**
   * Starts every vehicle.
   *
   * @param intervalMs the time between ticks (ms)
   */
  start(intervalMs = 1000): void {
    this.vehicles.forEach(vehicle => vehicle.start(intervalMs))
  }

  /** Stops every vehicle, and the router. */
  stop(): void {
    this.vehicles.forEach(vehicle => vehicle.stop())
    this.router.close()
  }

  /**
   * Makes the vehicle with system id `i + 1`, on a stream of its own into the router, `i` steps east of the first.
   *
   * @param i its index
   * @returns the vehicle
   */
  private add(i: number): SimulatedAutopilot {
    const [ours, theirs] = MemoryStream.pair()
    this.router.addLink(ours)
    const vehicle = new SimulatedAutopilot(theirs, this.params(), i + 1, 1)
    const c = vehicle.control
    c.homeLon += i * FLEET_SPACING_E7
    c.lon = c.homeLon

    return vehicle
  }
}
