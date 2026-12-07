// The other aircraft an ADS-B receiver hears: the vehicle's, or one on the network, of which the vehicle is told if it is to be.
import type { Aircraft, TrafficSource } from '@flight-deck/contract'
import {
  AdsbEmitterType, AdsbFlags, AdsbVehicle, AisVessel, Collision, GlobalPositionInt, type Received,
} from '@flight-deck/mavlink'
import type { VehicleLink } from './link'
import { Tap } from './tap'
import { type FeedParts, type Known, TrafficFeed } from './trafficFeed'

/** How often they are told (ms). */
const TELL_MS = 1000

/** How long one that is not heard any more is told (ms), and a threat that is not said any more lasts (ms). */
const [KEEP_MS, THREAT_MS] = [30_000, 5000]

/** The vehicle is told of one a second, of the nearest few no farther than this (m). */
const [SEND_MOST, SEND_M] = [10, 10_000]

/** Metres in a degree of latitude. */
const DEGREE = 111_320

/** An aircraft of which nothing is known but its address. */
const UNKNOWN = { callsign: '', squawk: '', alt: 0, heading: 0, speed: 0, climb: 0 }

/** What is sent of those the network hears. */
const FLAGS = AdsbFlags.VALID_COORDS | AdsbFlags.VALID_ALTITUDE | AdsbFlags.VALID_HEADING | AdsbFlags.VALID_VELOCITY
  | AdsbFlags.VALID_CALLSIGN

/** An aircraft, and when it was heard. */
interface Heard {
  at: number
  own: boolean
  known: Known
}

/**
 * What a message says of an aircraft.
 *
 * @param m the message
 * @returns what it says
 */
function knownOf(m: AdsbVehicle): Known {
  return {
    icao: m.ICAOAddress, callsign: m.callsign.replaceAll('\0', '').trim(), lat: m.lat / 1e7, lon: m.lon / 1e7,
    alt: m.altitude / 1000, heading: m.heading / 100, speed: m.horVelocity / 100, climb: m.verVelocity / 100,
    squawk: m.squawk === 0 ? '' : String(m.squawk).padStart(4, '0'),
    ...m.emitterType === AdsbEmitterType.POINT_OBSTACLE ? { kind: 'obstacle' as const } : {},
  }
}

/** A heading of a ship that is not known. */
const NO_HEADING = 36_000

/**
 * What a ship says.
 *
 * @param m the message
 * @returns what is known of it
 */
function shipOf(m: AisVessel): Known {
  return {
    icao: m.MMSI, callsign: m.name.replaceAll('\0', '').trim(), lat: m.lat / 1e7, lon: m.lon / 1e7, alt: 0,
    heading: (m.heading < NO_HEADING ? m.heading : m.COG) / 100, speed: m.velocity / 100, kind: 'ship',
  }
}

/**
 * The message that tells the vehicle of an aircraft.
 *
 * @param one the aircraft
 * @returns the message
 */
function messageOf(one: Aircraft): AdsbVehicle {
  return Object.assign(new AdsbVehicle(), {
    ICAOAddress: one.icao, callsign: one.callsign.slice(0, 8), lat: Math.round(one.lat * 1e7), lon: Math.round(one.lon * 1e7),
    altitude: Math.round(one.alt * 1000), altitudeType: 1, heading: Math.round(one.heading * 100), tslc: 1, flags: FLAGS,
    horVelocity: Math.round(one.speed * 100), verVelocity: Math.round(one.climb * 100), squawk: Number(one.squawk) || 0,
  })
}

/**
 * Whether it is known where an aircraft is.
 *
 * @param one what is known of it
 * @returns true when it is
 */
function isPlaced(one: Partial<Aircraft>): one is Aircraft {
  return one.icao !== 0 && one.lat !== undefined && one.lon !== undefined
}

/**
 * What a vehicle says of where it is.
 *
 * @param m a message
 * @param before what it said before
 * @returns its place
 */
function placeOf(m: Received['message'], before: { lat: number, lon: number } | null): { lat: number, lon: number } | null {
  return m instanceof GlobalPositionInt && m.lat !== 0 ? { lat: m.lat / 1e7, lon: m.lon / 1e7 } : before
}

/** What the other aircraft need of the app. */
interface Parts extends Pick<FeedParts, 'open' | 'get' | 'wait'> {
  /** The link. */
  link: Pick<VehicleLink, 'connection'>
  /** Hears them. */
  tell(traffic: Aircraft[]): void
  /** The time now (ms). */
  clock?(): number
}

/** The other aircraft. */
export class Traffic {
  private readonly heard = new Map<number, Heard>()
  private readonly threats = new Map<number, { at: number, level: number }>()
  private readonly tap: Tap
  private readonly feed: TrafficFeed
  private at: { lat: number, lon: number } | null = null
  private sending = false
  private turn = 0
  private told = 0

  /**
   * The other aircraft.
   *
   * @param parts what they need
   */
  constructor(private readonly parts: Parts) {
    this.tap = new Tap(parts.link, r => this.hear(r))
    const { open, get, wait } = parts
    this.feed = new TrafficFeed({ open, get, wait, where: () => this.at, hear: one => this.note(one, false) })
    setInterval(() => this.round(), TELL_MS).unref()
  }

  /**
   * Hears of them on the network too.
   *
   * @param source where, and whether the vehicle is told
   */
  use(source: TrafficSource): void {
    this.sending = source.send
    this.feed.use(source.address.trim())
  }

  /** Tells them, and forgets the old ones. */
  round(): void {
    if (this.tap.follow()) {
      this.at = null
    }
    this.forget()
    const list = this.list()
    if (list.length > 0 || this.told > 0) {
      this.told = list.length
      this.parts.tell(list)
    }
    void this.send(list)
  }

  /** Forgets those that are not heard any more. */
  private forget(): void {
    const now = this.now()
    this.heard.forEach(({ at }, icao) => now - at > KEEP_MS && this.heard.delete(icao))
    this.threats.forEach(({ at }, icao) => now - at > THREAT_MS && this.threats.delete(icao))
  }

  /**
   * The time.
   *
   * @returns it (ms)
   */
  private now(): number {
    return (this.parts.clock ?? Date.now)()
  }

  /**
   * Those whose place is known.
   *
   * @returns them
   */
  private list(): Aircraft[] {
    return [...this.heard.values()].map(({ known, own }) => (
      { ...UNKNOWN, ...known, own, threat: this.threats.get(known.icao)?.level ?? 0 })).filter(isPlaced)
  }

  /**
   * Tells the vehicle of one the network hears, another each time.
   *
   * @param list the aircraft
   */
  private async send(list: Aircraft[]): Promise<void> {
    const near = this.sending ? this.nearest(list) : []
    this.turn += 1

    try {
      await Promise.all(near.slice(this.turn % near.length).slice(0, 1)
        .map(one => this.parts.link.connection()?.conn.send(messageOf(one))))
    } catch {
      // (the link is gone: the next time)
    }
  }

  /**
   * The nearest of those the network hears.
   *
   * @param list the aircraft
   * @returns the nearest few
   */
  private nearest(list: Aircraft[]): Aircraft[] {
    const { at } = this
    if (at === null) {
      return []
    }
    const far = ({ lat, lon }: Aircraft): number => (
      Math.hypot(lat - at.lat, (lon - at.lon) * Math.cos(at.lat * Math.PI / 180)) * DEGREE)

    return list.filter(one => !one.own && far(one) <= SEND_M).toSorted((a, b) => far(a) - far(b)).slice(0, SEND_MOST)
  }

  /**
   * Hears a message.
   *
   * @param r the message
   */
  private hear(r: Received): void {
    const m = r.message
    if (m instanceof AdsbVehicle) {
      this.note(knownOf(m), true)
    } else if (m instanceof AisVessel) {
      this.note(shipOf(m), true)
    } else if (m instanceof Collision) {
      this.threats.set(m.id, { at: this.now(), level: m.threatLevel })
    } else {
      this.place(r)
    }
  }

  /**
   * Notes where the vehicle is.
   *
   * @param r a message
   */
  private place(r: Received): void {
    if (r.packet.header.sysid === this.parts.link.connection()?.target.system) {
      this.at = placeOf(r.message, this.at)
    }
  }

  /**
   * Notes an aircraft: what the vehicle hears itself is not taken from the network.
   *
   * @param known what is known of it
   * @param own whether the vehicle hears it
   */
  private note(known: Known, own: boolean): void {
    const before = { own: false, known: {}, ...this.heard.get(known.icao) }
    if (own || !before.own) {
      this.heard.set(known.icao, { at: this.now(), own, known: { ...before.known, ...known } })
    }
  }
}
