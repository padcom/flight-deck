// RTK corrections for the vehicle's GPS (Mission Planner's RTK/GPS Inject): a base station's RTCM 3 messages, from a serial port,
// a TCP connection or an NTRIP caster, sent on to the vehicle. A source that ends is opened again until the user stops it; one
// that says no (a wrong password) is not. A u-blox GPS on a serial port is made a base first, when the user wants that.
import type { ControlOutcome, RtkSource, RtkState, VehicleState } from '@flight-deck/contract'
import { type ByteStream, type GpsRtcmData, chunks, delay } from '@flight-deck/mavlink'
import { type NtripSource, ggaOf, ntripAnswer, ntripRequest } from './ntrip'
import { DONE, refusal } from './outcomes'
import type { ToolPorts } from './ports'
import { RtcmSplitter, basePlace, rtcmKind, rtcmParts } from './rtcm'
import { UbxSplitter, baseSetup, refusesBase, surveyOf } from './ubx'

/** What the corrections work with. */
export interface RtkParts {
  /** Opens serial ports. */
  ports: Pick<ToolPorts, 'open'>
  /** Opens TCP connections. */
  connect: (host: string, port: number) => Promise<ByteStream>
  /** Sends to the vehicle; nothing without one. */
  send: (message: GpsRtcmData) => Promise<void>
  /** What is known of the vehicle. */
  vehicle: () => VehicleState
  /** Hears how it goes. */
  tell: (state: RtkState) => void
  /** How long until a source that ended is opened again, and how often the state is told (ms). */
  wait?: { retry: number, tell: number, gga: number }
}

/** The waits. */
const WAITS = { retry: 5000, tell: 1000, gga: 10_000 }

/** How long a GPS is given for each message that sets it up (ms). */
const SETTLE_MS = 20

/** Nothing sent. */
const OFF: RtkState = { phase: 'off', bytes: 0, dropped: 0, messages: {} }

/** A source that will not do, however often it is asked. */
class Refused extends Error {}

/** An open source. */
interface Opened { stream: ByteStream, release: () => void }

/**
 * The messages that set a source up.
 *
 * @param source the source
 * @returns them: none for one that is left as it is
 */
function setupOf(source: RtkSource): Uint8Array[] {
  return source.kind === 'serial' && source.base !== undefined ? baseSetup(source.base, source.baud) : []
}

/** The corrections. */
export class Rtk {
  private now: RtkState = OFF
  private run: { stop: AbortController, opened: Opened | null } | null = null
  private sequence = 0

  /**
   * The corrections.
   *
   * @param parts what they work with
   */
  constructor(private readonly parts: RtkParts) {}

  /**
   * How it goes.
   *
   * @returns the state
   */
  state(): RtkState {
    return this.now
  }

  /**
   * Changes the state and tells it.
   *
   * @param change what changes
   */
  private set(change: Partial<RtkState>): void {
    this.now = { ...this.now, ...change }
    this.parts.tell(this.now)
  }

  /**
   * Starts.
   *
   * @param source where the corrections come from
   * @returns done: how it goes is in the state
   */
  start(source: RtkSource): ControlOutcome {
    if (this.run !== null) {
      return refusal('rtk.reason.running')
    }
    this.run = { stop: new AbortController(), opened: null }
    this.now = OFF
    this.set({ phase: 'opening' })
    void this.keepOpen(source, this.run.stop.signal)

    return DONE
  }

  /**
   * Stops.
   *
   * @returns done
   */
  stop(): ControlOutcome {
    this.run?.stop.abort()
    this.run?.opened?.release()
    this.run = null
    this.set({ phase: 'off' })

    return DONE
  }

  /**
   * Opens the source, again whenever it ends, until it is stopped.
   *
   * @param source the source
   * @param signal tells when it is stopped
   */
  private async keepOpen(source: RtkSource, signal: AbortSignal): Promise<void> {
    const told = setInterval(() => this.set({}), this.wait().tell)
    signal.addEventListener('abort', () => clearInterval(told))

    while (!signal.aborted) {
      // eslint-disable-next-line no-await-in-loop -- one opening after the other
      await this.once(source, signal)
      // eslint-disable-next-line no-await-in-loop -- it waits before the next
      await delay(this.wait().retry, signal).catch(() => undefined)
    }
  }

  /**
   * The waits.
   *
   * @returns them
   */
  private wait(): typeof WAITS {
    return this.parts.wait ?? WAITS
  }

  /**
   * Opens the source and sends what comes, until it ends.
   *
   * @param source the source
   * @param signal tells when it is stopped
   */
  private async once(source: RtkSource, signal: AbortSignal): Promise<void> {
    try {
      await this.sendAll(source, signal)
      this.ended(signal, 'rtk.reason.ended')
    } catch (error) {
      if (error instanceof Refused) {
        this.refused(signal, error.message)
      } else {
        this.ended(signal, 'rtk.reason.failed', String(error))
      }
    }
  }

  /**
   * The source ended: it is opened again.
   *
   * @param signal tells whether it was stopped, which says nothing
   * @param reasonKey why
   * @param why the error's words
   */
  private ended(signal: AbortSignal, reasonKey: string, why = ''): void {
    if (!signal.aborted) {
      this.set({ phase: 'opening', reasonKey, reasonParams: { why } })
    }
  }

  /**
   * The source said no.
   *
   * @param signal tells whether it was stopped, which says nothing
   * @param reasonKey why
   */
  private refused(signal: AbortSignal, reasonKey: string): void {
    if (!signal.aborted) {
      this.stop()
      this.set({ phase: 'failed', reasonKey })
    }
  }

  /**
   * Opens a source.
   *
   * @param source the source
   * @returns the stream, and what closes it
   */
  private async open(source: RtkSource): Promise<Opened> {
    if (source.kind !== 'serial') {
      const stream = await this.parts.connect(source.host, source.port)

      return { stream, release: () => stream.close() }
    }
    const opened = await this.parts.ports.open(source)
    if (opened.ok) {
      return opened
    }
    // A port that is gone may come back; one that is in use or not chosen will not do.
    throw opened.reasonKey === 'ports.reason.failed' ? new Error(opened.reasonKey) : new Refused(opened.reasonKey)
  }

  /**
   * Opens the source and sends what comes on.
   *
   * @param source the source
   * @param signal tells when it is stopped
   */
  private async sendAll(source: RtkSource, signal: AbortSignal): Promise<void> {
    const opened = await this.open(source)
    if (signal.aborted || this.run === null) {
      opened.release()

      return
    }
    this.run.opened = opened
    const stopAsking = source.kind === 'ntrip' ? await this.ask(opened.stream, source) : () => undefined
    try {
      await this.setUp(opened.stream, source)
      this.accept(source)
      await this.forward(opened.stream, source)
    } finally {
      stopAsking()
      opened.release()
    }
  }

  /**
   * Makes a u-blox GPS a base, when the source says so.
   *
   * @param stream its port
   * @param source the source
   */
  private async setUp(stream: ByteStream, source: RtkSource): Promise<void> {
    this.now = { ...this.now, base: undefined, survey: undefined }

    for (const message of setupOf(source)) {
      // eslint-disable-next-line no-await-in-loop -- in their order, with time for each
      await stream.write(message)
      // eslint-disable-next-line no-await-in-loop -- in their order, with time for each
      await delay(SETTLE_MS)
    }
  }

  /**
   * What hears a u-blox GPS that was made a base.
   *
   * @param source the source
   * @returns what takes its bytes
   */
  private listener(source: RtkSource): (bytes: Uint8Array) => void {
    const ubx = new UbxSplitter()

    return setupOf(source).length > 0 ? bytes => this.hear(ubx.push(bytes)) : () => undefined
  }

  /**
   * Hears what a u-blox GPS says of being a base.
   *
   * @param frames what it said
   */
  private hear(frames: ReturnType<UbxSplitter['push']>): void {
    if (frames.some(frame => refusesBase(frame))) {
      throw new Refused('rtk.reason.noBase')
    }
    const survey = frames.map(frame => surveyOf(frame)).findLast(one => one !== undefined)
    this.now = { ...this.now, survey: survey ?? this.now.survey }
  }

  /**
   * A source that answers no question is on as soon as it is open.
   *
   * @param source the source
   */
  private accept(source: RtkSource): void {
    if (source.kind !== 'ntrip') {
      this.set({ phase: 'on', reasonKey: undefined })
    }
  }

  /**
   * Asks a caster for its stream, and tells it where the vehicle is when the user said so.
   *
   * @param stream the connection
   * @param source the caster
   * @returns what stops telling it
   */
  private async ask(stream: ByteStream, source: NtripSource): Promise<() => void> {
    await stream.write(new TextEncoder().encode(ntripRequest(source)))

    if (!source.sendPosition) {
      return () => undefined
    }
    const timer = setInterval(() => void this.where(stream), this.wait().gga)
    await this.where(stream)

    return () => clearInterval(timer)
  }

  /**
   * Tells a caster where the vehicle is, once that is known.
   *
   * @param stream the connection
   */
  private async where(stream: ByteStream): Promise<void> {
    const { position } = this.parts.vehicle()

    if (position !== null) {
      const gga = ggaOf({ lat: position.lat, lon: position.lon, alt: position.altMsl }, new Date())
      await stream.write(new TextEncoder().encode(gga)).catch(() => undefined)
    }
  }

  /**
   * Sends what comes on to the vehicle.
   *
   * @param stream the source's bytes
   * @param source the source
   */
  private async forward(stream: ByteStream, source: RtkSource): Promise<void> {
    const splitter = new RtcmSplitter()
    const hear = this.listener(source)
    // A caster's first line is an answer.
    let head: string | null = source.kind === 'ntrip' ? '' : null

    for await (const bytes of chunks(stream)) {
      head = head === null ? null : this.answered(head + new TextDecoder('latin1').decode(bytes))
      hear(bytes)
      const frames = splitter.push(bytes)
      this.now = { ...this.now, bytes: this.now.bytes + bytes.length }
      await Promise.all(frames.map(frame => this.pass(frame)))
    }
  }

  /**
   * Reads a caster's answer.
   *
   * @param head what it said so far
   * @returns null once it said yes, else what it said so far
   */
  private answered(head: string): string | null {
    if (!head.includes('\n') && head.length < 1000) {
      return head
    }
    const answer = ntripAnswer(head.split('\r\n')[0]!)
    if (answer !== 'ok') {
      throw new Refused(answer)
    }
    this.set({ phase: 'on', reasonKey: undefined })

    return null
  }

  /**
   * Keeps where the base says it is.
   *
   * @param frame a message
   */
  private place(frame: Uint8Array): void {
    this.now = { ...this.now, base: basePlace(frame) ?? this.now.base }
  }

  /**
   * Sends a message to the vehicle.
   *
   * @param frame the message
   */
  private async pass(frame: Uint8Array): Promise<void> {
    const parts = rtcmParts(frame, this.sequence)
    const kind = rtcmKind(frame)
    this.place(frame)
    const { messages, dropped } = this.now
    this.sequence = (this.sequence + 1) % 32
    this.now = {
      ...this.now,
      messages: { ...messages, [kind]: (messages[kind] ?? 0) + 1 },
      dropped: dropped + (parts.length === 0 ? 1 : 0),
    }

    for (const part of parts) {
      // eslint-disable-next-line no-await-in-loop -- in their order
      await this.parts.send(part).catch(() => undefined)
    }
  }
}
