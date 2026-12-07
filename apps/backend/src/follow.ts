// The vehicle follows a GPS of this computer's (Mission Planner's Follow Me): while it is armed and in GUIDED it is sent to
// where the GPS is, once a second or as often as is asked. Another mode, set by the pilot, ends that at once; this never
// changes the mode.
import type { ControlOutcome, FollowState, ToolPort, VehicleState } from '@flight-deck/contract'
import type { ByteStream } from '@flight-deck/mavlink'
import { placeOfLine } from './nmea'
import { DONE, refusal } from './outcomes'
import type { ToolPorts } from './ports'
import { chunksOf } from './tap'

/** GUIDED's number for a Copter and for a Plane or Rover. */
const GUIDED = [4, 15]

/** The most often it is sent (times a second). */
const MOST_HZ = 10

/** How old a place may be (ms). */
const FRESH_MS = 3000

/** What it needs of the app. */
export interface FollowParts {
  /** Opens the GPS's port. */
  ports: Pick<ToolPorts, 'open'>
  /** What is known of the vehicle. */
  vehicle(): VehicleState
  /** Sends it to a place. */
  go(lat: number, lon: number, alt: number): Promise<unknown>
  /** Hears how it goes. */
  tell(state: FollowState): void
}

/**
 * How often the vehicle is sent (ms).
 *
 * @param hz times a second
 * @returns the time between
 */
function everyOf(hz = 1): number {
  return 1000 / Math.min(MOST_HZ, Math.max(0.1, hz))
}

/**
 * Why a vehicle can't be sent anywhere.
 *
 * @param vehicle the vehicle
 * @returns the message, or null
 */
function notReady(vehicle: VehicleState): string | null {
  const { heartbeat } = vehicle
  if (heartbeat?.armed !== true) {
    return 'follow.waiting.armed'
  }

  return GUIDED.includes(heartbeat.mode) ? null : 'follow.waiting.guided'
}

/** The vehicle that follows. */
export class Follow {
  private run: { release: () => void, timer: NodeJS.Timeout } | null = null
  private place: { lat: number, lon: number } | null = null
  private heardAt = 0
  private opening = false
  private going = false

  /**
   * The vehicle that follows.
   *
   * @param parts what it needs
   */
  constructor(private readonly parts: FollowParts) {}

  /**
   * Begins.
   *
   * @param setup the GPS's port, and how high above home
   * @returns how it went
   */
  async start(setup: ToolPort & { alt: number, hz?: number }): Promise<ControlOutcome> {
    const why = this.objection(setup.alt)
    if (why !== null) {
      return refusal(why)
    }
    this.opening = true
    const opened = await this.parts.ports.open(setup)
    this.opening = false

    if (!opened.ok) {
      return opened
    }
    const timer = setInterval(() => void this.go(setup.alt), everyOf(setup.hz))
    this.run = { release: opened.release, timer }
    this.place = null
    void this.hear(opened.stream)
    this.say()

    return DONE
  }

  /**
   * Why it can't begin.
   *
   * @param alt how high
   * @returns the message, or null
   */
  private objection(alt: number): string | null {
    if (this.run !== null || this.opening) {
      return 'follow.reason.running'
    }

    return alt >= 1 ? null : 'action.reason.invalid'
  }

  /**
   * Ends: the vehicle stays where it was sent last.
   *
   * @returns done
   */
  stop(): ControlOutcome {
    clearInterval(this.run?.timer)
    this.run?.release()
    this.run = null
    this.say()

    return DONE
  }

  /**
   * Why the vehicle is not sent now.
   *
   * @returns the message, or null
   */
  private waiting(): string | null {
    return this.place === null || Date.now() - this.heardAt > FRESH_MS ? 'follow.waiting.gps' : notReady(this.parts.vehicle())
  }

  /** Says how it goes. */
  private say(): void {
    this.parts.tell({ on: this.run !== null, place: this.place, waiting: this.run === null ? null : this.waiting() })
  }

  /**
   * Sends the vehicle to the GPS, unless it is still being sent.
   *
   * @param alt how high
   */
  private async go(alt: number): Promise<void> {
    this.say()

    if (this.waiting() !== null || this.going) {
      return
    }
    this.going = true

    try {
      await this.parts.go(this.place!.lat, this.place!.lon, alt)
    } catch {
      // the next time will tell
    }
    this.going = false
  }

  /**
   * Hears the GPS until its port is closed.
   *
   * @param stream the port
   */
  private async hear(stream: ByteStream): Promise<void> {
    let text = ''
    try {
      for await (const bytes of chunksOf(stream)) {
        const lines = (text + new TextDecoder('latin1').decode(bytes)).split('\n')
        text = lines.pop()!.slice(-200)
        lines.forEach(line => this.take(placeOfLine(line)))
      }
    } catch {
      // it was pulled out
    }

    if (this.run !== null) {
      this.stop()
    }
  }

  /**
   * Takes a place.
   *
   * @param place the place; null: the GPS doesn't know; undefined: it said something else
   */
  private take(place: FollowState['place'] | undefined): void {
    if (place !== undefined) {
      this.place = place
      this.heardAt = Date.now()
    }
  }
}
