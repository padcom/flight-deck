// The other aircraft an ADS-B receiver of the vehicle's hears.
import type { Aircraft } from '@flight-deck/contract'
import { AdsbVehicle, type Received } from '@flight-deck/mavlink'
import type { VehicleLink } from './link'
import { Tap } from './tap'

/** How often they are told (ms). */
const TELL_MS = 1000

/** How long one that is not heard any more is told (ms). */
const KEEP_MS = 30_000

/** The other aircraft. */
export class Traffic {
  private readonly heard = new Map<number, { at: number, aircraft: Aircraft }>()
  private readonly tap: Tap
  private told = 0

  /**
   * The other aircraft.
   *
   * @param link the link
   * @param tell hears them
   * @param clock the time now (ms)
   */
  constructor(
    link: Pick<VehicleLink, 'connection'>, private readonly tell: (traffic: Aircraft[]) => void,
    private readonly clock = Date.now,
  ) {
    this.tap = new Tap(link, r => this.hear(r))
    setInterval(() => this.round(), TELL_MS).unref()
  }

  /** Tells them, and forgets the old ones. */
  round(): void {
    this.tap.follow()
    const now = this.clock()
    this.heard.forEach(({ at }, icao) => now - at > KEEP_MS && this.heard.delete(icao))

    if (this.heard.size > 0 || this.told > 0) {
      this.told = this.heard.size
      this.tell([...this.heard.values()].map(({ aircraft }) => aircraft))
    }
  }

  /**
   * Notes one.
   *
   * @param r a message
   */
  private hear(r: Received): void {
    const m = r.message
    if (m instanceof AdsbVehicle && m.ICAOAddress !== 0) {
      const [lat, lon] = [m.lat / 1e7, m.lon / 1e7]
      const callsign = m.callsign.replaceAll('\0', '').trim()
      this.heard.set(m.ICAOAddress, {
        at: this.clock(), aircraft: {
          icao: m.ICAOAddress, callsign, lat, lon, alt: m.altitude / 1000, heading: m.heading / 100, speed: m.horVelocity / 100,
        },
      })
    }
  }
}
