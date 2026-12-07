// Where this computer is, by its GPS (Mission Planner's Moving Base): shown on the map, and, when it is asked for, kept as the
// vehicle's rally point, so that it comes back to a base that moves.
import type { ControlOutcome, MissionItem, MovingBaseSetup, MovingBaseState } from '@flight-deck/contract'
import type { ByteStream } from '@flight-deck/mavlink'
import { rallyToWire } from '@flight-deck/mission'
import { placeOfLine } from './nmea'
import { DONE, refusal } from './outcomes'
import type { ToolPorts } from './ports'
import { chunksOf } from './tap'

/** How old a place may be (ms). */
const FRESH_MS = 3000

/** How often the rally point may be moved (ms), and how far the base must have moved for it (m). */
const [RALLY_MS, RALLY_M] = [5000, 5]

/** How many metres a degree of latitude is. */
const DEGREE_M = 111_320

/** What it needs of the app. */
export interface MovingBaseParts {
  /** Opens the GPS's port. */
  ports: Pick<ToolPorts, 'open'>
  /** Replaces the vehicle's rally points. */
  write(items: MissionItem[]): Promise<ControlOutcome>
  /** Hears how it goes. */
  tell(state: MovingBaseState): void
  /** How often the rally point may be moved (ms). */
  every?: number
}

/** A place. */
type Place = NonNullable<MovingBaseState['place']>

/**
 * How far two places are apart.
 *
 * @param a the one
 * @param b the other
 * @returns metres
 */
function apart(a: Place, b: Place): number {
  return Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos(a.lat * Math.PI / 180)) * DEGREE_M
}

/** The moving base. */
export class MovingBase {
  private run: { release: () => void, timer: NodeJS.Timeout | undefined, setup: MovingBaseSetup } | null = null
  private opening = false
  private place: Place | null = null
  private heardAt = 0
  private rallied: Place | null = null
  private writing = false
  private outcome: ControlOutcome | null = null

  /**
   * The moving base.
   *
   * @param parts what it needs of the app
   */
  constructor(private readonly parts: MovingBaseParts) {}

  /**
   * Begins.
   *
   * @param setup the GPS, and whether the rally point is kept there
   * @returns whether it began
   */
  async start(setup: MovingBaseSetup): Promise<ControlOutcome> {
    const why = this.objection(setup)
    if (why !== null) {
      return refusal(why)
    }
    this.opening = true
    const opened = await this.parts.ports.open(setup)
    this.opening = false

    if (!opened.ok) {
      return opened
    }
    Object.assign(this, { place: null, rallied: null, outcome: null })
    this.run = { release: opened.release, setup, timer: this.timerOf(setup) }
    void this.hear(opened.stream)
    this.say()

    return DONE
  }

  /**
   * Ends it.
   *
   * @returns done
   */
  stop(): ControlOutcome {
    clearInterval(this.run?.timer)
    this.run?.release()
    this.run = null
    this.place = null
    this.say()

    return DONE
  }

  /**
   * What moves the rally point now and then.
   *
   * @param setup whether it is moved
   * @returns the timer, if it is
   */
  private timerOf(setup: MovingBaseSetup): NodeJS.Timeout | undefined {
    return setup.rally ? setInterval(() => void this.rally(), this.parts.every ?? RALLY_MS) : undefined
  }

  /**
   * Whether it runs, or is about to.
   *
   * @returns true when it does
   */
  private begun(): boolean {
    return this.run !== null || this.opening
  }

  /**
   * Why it can't begin.
   *
   * @param setup how
   * @returns the message key, or null
   */
  private objection(setup: MovingBaseSetup): string | null {
    if (setup.rally && setup.alt < 1) {
      return 'action.reason.invalid'
    }

    return this.begun() ? 'base.reason.running' : null
  }

  /**
   * Whether the base is known to be somewhere else than the rally point.
   *
   * @param place where the base is
   * @returns true when it is
   */
  private strayed(place: Place): boolean {
    const far = this.rallied === null || apart(place, this.rallied) >= RALLY_M

    return far && Date.now() - this.heardAt <= FRESH_MS
  }

  /**
   * Moves the rally point, if it is to be.
   */
  private async rally(): Promise<void> {
    const { place, run } = this
    if (run !== null && place !== null && this.strayed(place)) {
      await this.move(place, run.setup.alt)
    }
  }

  /**
   * Moves the rally point, unless it is being moved.
   *
   * @param to where
   * @param alt how high (m)
   */
  private async move(to: Place, alt: number): Promise<void> {
    if (this.writing) {
      return
    }
    this.writing = true
    this.outcome = await this.parts.write(rallyToWire([{ ...to, alt }]))
    this.writing = false
    this.rallied = this.outcome.ok ? to : null
    this.say()
  }

  /** Says how it goes. */
  private say(): void {
    this.parts.tell({ on: this.run !== null, place: this.place, rally: this.outcome })
  }

  /**
   * Listens to the GPS.
   *
   * @param stream what it says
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
   * Takes what the GPS says.
   *
   * @param place where it is; null when it doesn't know; undefined when it said something else
   */
  private take(place: Place | null | undefined): void {
    if (place !== undefined) {
      // (the vehicle keeps places to the seventh digit)
      this.place = place === null ? null : { lat: Number(place.lat.toFixed(7)), lon: Number(place.lon.toFixed(7)) }
      this.heardAt = Date.now()
      this.say()
    }
  }
}
