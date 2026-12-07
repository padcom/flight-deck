// What is sent on (Mission Planner's MAVLink mirror, NMEA and Cursor on Target outputs): the link itself to another ground
// station, or where the vehicle is.
import type { ControlOutcome, Output, OutputKind, OutputTarget, VehicleState } from '@flight-deck/contract'
import type { ByteStream } from '@flight-deck/mavlink'
import type { VehicleLink } from './link'
import { cotOf, nmeaOf } from './nmea'
import { DONE, refusal } from './outcomes'
import { Tap, chunksOf } from './tap'

/** How often a place is sent (ms). */
const EVERY: Readonly<Record<Exclude<OutputKind, 'mavlink'>, number>> = { nmea: 200, cot: 1000 }

/** How often the list is told (ms). */
const TELL_MS = 1000

/** The most that may wait to be sent to one that takes nothing. */
const MOST_WAITING = 200

/** What it needs of the app. */
export interface OutputParts {
  /** The link. */
  link: Pick<VehicleLink, 'connection'> & { vehicle(): VehicleState }
  /** Opens where something is sent. */
  open(target: OutputTarget): Promise<ByteStream>
  /** Hears what is sent on. */
  tell(outputs: Output[]): void
}

/** Something that is sent on. */
class Sending {
  private readonly tap: Tap
  private waiting = 0
  private readonly timer: NodeJS.Timeout
  sent = 0
  error: string | null = null

  /**
   * Begins to send.
   *
   * @param id its number
   * @param what what is sent, and where
   * @param stream where it is sent
   * @param link the link
   */
  constructor(
    readonly id: number, readonly what: Pick<Output, 'what' | 'target' | 'control'>, private readonly stream: ByteStream,
    private readonly link: OutputParts['link'],
  ) {
    this.tap = new Tap(link, r => void this.send(r.packet.buffer))
    this.timer = setInterval(() => this.round(), what.what === 'mavlink' ? 500 : EVERY[what.what])
    this.round()
    void this.hear()
  }

  /**
   * It as the list has it.
   *
   * @returns it
   */
  said(): Output {
    return { id: this.id, ...this.what, sent: this.sent, error: this.error }
  }

  /**
   * Ends it.
   *
   * @param error why, unless the user wants it
   */
  stop(error: string | null = null): void {
    this.error ??= error
    clearInterval(this.timer)
    this.tap.stop()
    this.stream.close()
  }

  /** Sends where the vehicle is; the link itself is listened to. */
  private round(): void {
    if (this.what.what === 'mavlink') {
      this.tap.follow()
    } else {
      void this.send(new TextEncoder().encode(this.place()))
    }
  }

  /**
   * Where the vehicle is.
   *
   * @returns it, as it is to be said ('' while there is none)
   */
  private place(): string {
    const at = this.link.connection()
    if (at === null) {
      return ''
    }
    const [state, now] = [this.link.vehicle(), new Date()]

    return this.what.what === 'nmea' ? nmeaOf(state, now) : cotOf(state, at.target.system, now)
  }

  /**
   * Sends bytes.
   *
   * @param bytes the bytes
   */
  private async send(bytes: Uint8Array): Promise<void> {
    if (bytes.length === 0 || this.waiting >= MOST_WAITING) {
      return
    }
    this.waiting += 1

    try {
      await this.stream.write(bytes)
      this.sent += bytes.length
    } catch (error) {
      this.stop(String(error))
    }
    this.waiting -= 1
  }

  /** Hears what comes back: it goes to the vehicle only if the user lets it. */
  private async hear(): Promise<void> {
    try {
      for await (const bytes of chunksOf(this.stream)) {
        await this.back(bytes)
      }
      this.stop('closed')
    } catch (error) {
      this.stop(String(error))
    }
  }

  /**
   * Takes what comes back.
   *
   * @param bytes it
   */
  private async back(bytes: Uint8Array): Promise<void> {
    const { conn } = this.tap
    if (this.what.control && conn !== null) {
      await conn.stream.write(bytes)
    }
  }
}

/** What is sent on. */
export class Outputs {
  private readonly all = new Map<number, Sending>()
  private next = 1
  private timer: NodeJS.Timeout | null = null

  /**
   * What is sent on.
   *
   * @param parts what it needs
   */
  constructor(private readonly parts: OutputParts) {}

  /**
   * Begins to send something.
   *
   * @param what what, and where
   * @returns how it went
   */
  async start(what: Pick<Output, 'what' | 'target' | 'control'>): Promise<ControlOutcome> {
    try {
      const stream = await this.parts.open(what.target)
      const id = this.next
      this.next += 1
      this.all.set(id, new Sending(id, { ...what, control: what.control && what.what === 'mavlink' }, stream, this.parts.link))
    } catch (error) {
      return refusal('ports.reason.failed', { why: String(error) })
    }
    this.timer ??= setInterval(() => this.say(), TELL_MS)
    this.say()

    return DONE
  }

  /**
   * Ends something.
   *
   * @param id its number
   * @returns done
   */
  stop(id: number): ControlOutcome {
    this.all.get(id)?.stop()
    this.all.delete(id)

    if (this.all.size === 0) {
      clearInterval(this.timer ?? undefined)
      this.timer = null
    }
    this.say()

    return DONE
  }

  /** Tells the list. */
  private say(): void {
    this.parts.tell([...this.all.values()].map(one => one.said()))
  }
}
