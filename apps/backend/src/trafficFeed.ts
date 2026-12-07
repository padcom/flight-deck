// Other aircraft heard of on the network, as Mission Planner hears of them: from a receiver (dump1090 and the like) over TCP, in
// BaseStation's lines, or from a service of ADS-B Exchange's kind, which is asked about where the vehicle is.
import type { Aircraft } from '@flight-deck/contract'
import type { ByteStream } from '@flight-deck/mavlink'
import { chunksOf } from './tap'

/** Feet, knots and feet a minute in metres and metres a second. */
const [FOOT, KNOT, CLIMB] = [0.3048, 1852 / 3600, 0.3048 / 60]

/** How far around the vehicle the service is asked about (nautical miles). */
const RADIUS = 100

/** How often it is asked (ms), and how often after it refused. */
const [ASK_MS, REFUSED_MS] = [2000, 10_000]

/** A receiver's port. */
const RECEIVER_PORT = 30_003

/** What is known of an aircraft. */
export type Known = Partial<Omit<Aircraft, 'threat' | 'own'>> & { icao: number }

/** Where the fields of a line are. */
const FIELDS = { type: 0, icao: 4, callsign: 10, alt: 11, speed: 12, heading: 13, lat: 14, lon: 15, climb: 16, squawk: 17 }

/** The numbers of a line, and what each is in the vehicle's units. */
const NUMBERS = [['alt', FOOT], ['speed', KNOT], ['heading', 1], ['lat', 1], ['lon', 1], ['climb', CLIMB]] as const

/**
 * The fields of some names that say something.
 *
 * @param entries the names and what they say
 * @returns those that do
 */
function said(entries: readonly (readonly [string, unknown])[]): Record<string, unknown> {
  return Object.fromEntries(entries.filter(([, value]) => value !== '' && value !== undefined && !Number.isNaN(value)))
}

/**
 * Reads a line of a receiver's.
 *
 * @param line the line
 * @returns what it says of an aircraft, or null
 */
export function readLine(line: string): Known | null {
  const parts = line.trim().split(',')
  const icao = Number.parseInt(parts[FIELDS.icao] ?? '', 16)
  if (parts[FIELDS.type] !== 'MSG' || !(icao > 0)) {
    return null
  }
  const text = (name: keyof typeof FIELDS): string => (parts[FIELDS[name]] ?? '').trim()
  const number = (name: keyof typeof FIELDS, unit: number): number => (text(name) === '' ? Number.NaN : Number(text(name)) * unit)

  return {
    icao, ...said([
      ['callsign', text('callsign')],
      ['squawk', text('squawk')],
      ...NUMBERS.map(([name, unit]) => [name, number(name, unit)] as const),
    ]),
  }
}

/**
 * Reads a number of a service's.
 *
 * @param value the value
 * @param unit what it is in the vehicle's units
 * @returns the number (not one when it isn't: a height is "ground" on the ground)
 */
function scaled(value: unknown, unit: number): number {
  return typeof value === 'number' ? value * unit : Number.NaN
}

/**
 * Reads what a service answers.
 *
 * @param answer the answer
 * @returns the aircraft
 */
export function readAnswer(answer: unknown): Known[] {
  const list = (Object(answer) as { ac?: unknown }).ac
  const all = Array.isArray(list) ? list as Record<string, unknown>[] : []

  return all.map(one => ({
    icao: Number.parseInt(String(one.hex), 16),
    ...said([
      ['callsign', String(one.flight ?? '').trim()],
      ['squawk', String(one.squawk ?? '')],
      ['lat', scaled(one.lat, 1)],
      ['lon', scaled(one.lon, 1)],
      ['alt', one.alt_baro === 'ground' ? 0 : scaled(one.alt_baro, FOOT)],
      ['speed', scaled(one.gs, KNOT)],
      ['heading', scaled(one.track, 1)],
      ['climb', scaled(one.baro_rate, CLIMB)],
    ]),
  })).filter(({ icao }) => icao > 0)
}

/** What the feed needs. */
export interface FeedParts {
  /** Connects to a receiver. */
  open(host: string, port: number): Promise<ByteStream>
  /** Gets what a service answers. */
  get(url: string): Promise<unknown>
  /** Where the vehicle is, if known. */
  where(): { lat: number, lon: number } | null
  /** Hears of an aircraft. */
  hear(aircraft: Known): void
  /** Waits (ms). */
  wait(ms: number): Promise<unknown>
}

/** The feed. */
export class TrafficFeed {
  private run = 0
  private stream: ByteStream | null = null

  /**
   * The feed, of nothing yet.
   *
   * @param parts what it needs
   */
  constructor(private readonly parts: FeedParts) {}

  /**
   * Hears of the aircraft an address knows of, and no more of those another does.
   *
   * @param address the address ('' for none)
   */
  use(address: string): void {
    this.run += 1
    this.stream?.close()
    this.stream = null

    if (address !== '') {
      void this.follow(address, this.run)
    }
  }

  /**
   * Hears of them until another address is used.
   *
   * @param address the address
   * @param run which use of the feed this is
   */
  private async follow(address: string, run: number): Promise<void> {
    while (this.run === run) {
      // eslint-disable-next-line no-await-in-loop -- one after the other
      const worked = await this.turn(address, run)
      // eslint-disable-next-line no-await-in-loop -- one after the other
      await this.parts.wait(worked ? ASK_MS : REFUSED_MS)
    }
  }

  /**
   * Asks a service once, or listens to a receiver until it ends.
   *
   * @param address the address
   * @param run which use of the feed this is
   * @returns whether it worked
   */
  private async turn(address: string, run: number): Promise<boolean> {
    try {
      await (address.startsWith('http') ? this.ask(address) : this.listen(address, run))

      return true
    } catch {
      return false
    }
  }

  /**
   * Asks a service about where the vehicle is.
   *
   * @param address its address
   */
  private async ask(address: string): Promise<void> {
    const at = this.parts.where()
    if (at !== null) {
      const answer = await this.parts.get(`${address.replace(/\/+$/u, '')}/v2/point/${at.lat}/${at.lon}/${RADIUS}`)
      readAnswer(answer).forEach(one => this.parts.hear(one))
    }
  }

  /**
   * Listens to a receiver.
   *
   * @param address its address
   * @param run which use of the feed this is
   */
  private async listen(address: string, run: number): Promise<void> {
    const { hostname, port } = new URL(`tcp://${address}`)
    const stream = await this.parts.open(hostname, port === '' ? RECEIVER_PORT : Number(port))
    if (this.run === run) {
      this.stream = stream
      await this.read(stream)
    }
    stream.close()
  }

  /**
   * Reads a receiver's lines, until they end.
   *
   * @param stream the lines
   */
  private async read(stream: ByteStream): Promise<void> {
    const decoder = new TextDecoder()
    let rest = ''
    for await (const bytes of chunksOf(stream)) {
      const lines = (rest + decoder.decode(bytes, { stream: true })).split('\n')
      rest = lines.pop()!
      lines.map(readLine).filter(one => one !== null).forEach(one => this.parts.hear(one))
    }
  }
}
