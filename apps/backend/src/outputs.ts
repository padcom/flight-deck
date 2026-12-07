// What is sent on (Mission Planner's MAVLink mirror, NMEA and Cursor on Target outputs): the link itself to another ground
// station, or where the vehicle is.
import type { ControlOutcome, CotSetup, NmeaSetup, Output, OutputKind, OutputTarget, VehicleState } from '@flight-deck/contract'
import type { ByteStream } from '@flight-deck/mavlink'
import type { VehicleLink } from './link'
import { cotOf, cotSetup, nmeaOf, nmeaSetup } from './nmea'
import { DONE, refusal } from './outcomes'
import { Tap, chunksOf } from './tap'

/** How often a place is sent, or the link is looked for (ms). */
const EVERY: Readonly<Record<OutputKind, number>> = { mavlink: 500, nmea: 200, cot: 1000 }

/** How often the list is told (ms). */
const TELL_MS = 1000

/** The most that may wait to be sent to one that takes nothing. */
const MOST_WAITING = 200

/** How long it is before one that failed is tried again (ms). */
const RETRY_MS = 3000

/** What it needs of the app. */
export interface OutputParts {
  /** The link. */
  link: Pick<VehicleLink, 'connection'> & { vehicle(): VehicleState }
  /** Opens where something is sent. */
  open(target: OutputTarget): Promise<ByteStream>
  /** Hears what is sent on. */
  tell(outputs: Output[]): void
}

/** What is sent on, and where. */
type What = Pick<Output, 'what' | 'target' | 'control'> & { cot?: CotSetup, nmea?: NmeaSetup }

/**
 * How often something is sent (ms).
 *
 * @param what what it is
 * @returns the time between
 */
function everyOf(what: What): number {
  const asked = { mavlink: undefined, cot: what.cot?.seconds, nmea: what.nmea && 1 / what.nmea.hz }[what.what]

  return asked === undefined ? EVERY[what.what] : asked * 1000
}

/**
 * What is sent on, as it can be.
 *
 * @param what as it is asked for
 * @returns as it is
 */
function sound(what: What): What {
  return {
    ...what, control: what.control && what.what === 'mavlink', ...what.cot && { cot: cotSetup(what.cot) },
    ...what.nmea && { nmea: nmeaSetup(what.nmea) },
  }
}

/** Something that is sent on. */
class Sending {
  private readonly tap: Tap
  private waiting = 0
  private readonly timer: NodeJS.Timeout
  private retry: NodeJS.Timeout | undefined
  private stopped = false
  sent = 0
  error: string | null = null

  /**
   * Begins to send.
   *
   * @param id its number
   * @param what what is sent, and where
   * @param stream where it is sent
   * @param parts what it needs of the app
   */
  constructor(
    readonly id: number, readonly what: What, private stream: ByteStream,
    private readonly parts: Pick<OutputParts, 'link' | 'open'>,
  ) {
    this.tap = new Tap(parts.link, r => void this.send(r.packet.buffer))
    this.timer = setInterval(() => this.round(), everyOf(what))
    this.round()
    void this.hear(stream)
  }

  /**
   * It as the list has it.
   *
   * @returns it
   */
  said(): Output {
    const { what, target, control } = this.what

    return { id: this.id, what, target, control, sent: this.sent, error: this.error }
  }

  /** Ends it. */
  stop(): void {
    this.stopped = true
    clearInterval(this.timer)
    clearTimeout(this.retry)
    this.tap.stop()
    this.stream.close()
  }

  /**
   * Takes that a stream failed: another is tried in a while.
   *
   * @param stream the stream
   * @param error why
   */
  private fail(stream: ByteStream, error: string): void {
    if (this.stopped || stream !== this.stream || this.error !== null) {
      return
    }
    this.error = error
    stream.close()
    this.retry = setTimeout(() => void this.again(), RETRY_MS)
  }

  /** Tries another stream. */
  private async again(): Promise<void> {
    try {
      this.take(await this.parts.open(this.what.target))
    } catch (error) {
      if (!this.stopped) {
        this.error = String(error)
        this.retry = setTimeout(() => void this.again(), RETRY_MS)
      }
    }
  }

  /**
   * Sends to another stream from now on.
   *
   * @param stream the stream
   */
  private take(stream: ByteStream): void {
    if (this.stopped) {
      stream.close()

      return
    }
    this.stream = stream
    this.error = null
    void this.hear(stream)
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
    const at = this.parts.link.connection()
    if (at === null) {
      return ''
    }
    const [state, now] = [this.parts.link.vehicle(), new Date()]

    return this.what.what === 'nmea' ? nmeaOf(state, now, this.what.nmea) : cotOf(state, at.target.system, now, this.what.cot)
  }

  /**
   * Whether more can be sent now.
   *
   * @returns true when it can
   */
  private ready(): boolean {
    return this.error === null && this.waiting < MOST_WAITING
  }

  /**
   * Sends bytes.
   *
   * @param bytes the bytes
   */
  private async send(bytes: Uint8Array): Promise<void> {
    if (bytes.length === 0 || !this.ready()) {
      return
    }
    const { stream } = this
    this.waiting += 1

    try {
      await stream.write(bytes)
      this.sent += bytes.length
    } catch (error) {
      this.fail(stream, String(error))
    }
    this.waiting -= 1
  }

  /**
   * Hears what comes back: it goes to the vehicle only if the user lets it.
   *
   * @param stream where it comes from
   */
  private async hear(stream: ByteStream): Promise<void> {
    try {
      for await (const bytes of chunksOf(stream)) {
        await this.back(bytes)
      }
      this.fail(stream, 'closed')
    } catch (error) {
      this.fail(stream, String(error))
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
  async start(what: What): Promise<ControlOutcome> {
    try {
      const stream = await this.parts.open(what.target)
      const id = this.next
      this.next += 1
      this.all.set(id, new Sending(id, sound(what), stream, this.parts))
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
