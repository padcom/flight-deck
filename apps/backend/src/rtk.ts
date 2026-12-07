// RTK corrections for the vehicle's GPS (Mission Planner's RTK/GPS Inject): a base station's RTCM 3 messages, from a serial port,
// a TCP connection or an NTRIP caster, sent on to the vehicle. A source that ends is opened again until the user stops it; one
// that says no (a wrong password) is not. A u-blox GPS on a serial port is made a base first, when the user wants that.
import type { ControlOutcome, RtkBase, RtkReceiver, RtkSource, RtkState, ToolPort, VehicleState } from '@flight-deck/contract'
import { type ByteStream, type GpsRtcmData, chunks, delay } from '@flight-deck/mavlink'
import { type NtripSource, ggaOf, ntripAnswer, ntripRequest } from './ntrip'
import { DONE, refusal } from './outcomes'
import type { ToolPorts } from './ports'
import { RtcmSplitter, basePlace, rtcmKind, rtcmParts, satellitesOf } from './rtcm'
import { septentrioSetup, unicoreSetup } from './textBases'
import { UbxSplitter, baseSetup, refusesBase, speedSetup, surveyOf } from './ubx'

/** What the corrections work with. */
export interface RtkParts {
  /** Opens serial ports. */
  ports: Pick<ToolPorts, 'open'>
  /** Opens TCP connections. */
  connect: (host: string, port: number) => Promise<ByteStream>
  /** Opens UDP: to a computer, or (no host) from any. */
  udp: (host: string, port: number) => Promise<ByteStream>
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

/** The texts' receivers answer each command: the time they are given (ms). */
const TEXT_MS = 200

/** The speeds a u-blox may have. */
const SPEEDS = [9600, 38_400, 57_600, 115_200, 230_400, 460_800]

/** How long a u-blox is given to take its speed (ms). */
const SPEED_MS = 100

/** Nothing sent. */
const OFF: RtkState = { phase: 'off', bytes: 0, dropped: 0, messages: {}, heard: {}, satellites: {} }

/** A source that will not do, however often it is asked. */
class Refused extends Error {}

/** The most that is kept of what came (bytes): more than a day's. */
const RECORD_MOST = 64 * 1024 * 1024

/** An open source. */
interface Opened { stream: ByteStream, release: () => void }

/**
 * The messages that set a source up.
 *
 * @param source the source
 * @returns them: none for one that is left as it is
 */
function setupOf(source: RtkSource): Uint8Array[] {
  if (source.kind !== 'serial' || source.base === undefined) {
    return []
  }
  const lines = (texts: string[]): Uint8Array[] => texts.map(text => new TextEncoder().encode(`${text}\r\n`))
  const setups: Record<RtkReceiver, (base: RtkBase) => Uint8Array[]> = {
    ublox: base => baseSetup(base, source.baud, source.messages),
    septentrio: base => lines(septentrioSetup(base, source.messages)),
    unicore: base => lines(unicoreSetup(base, source.messages)),
  }

  return setups[source.receiver ?? 'ublox'](source.base)
}

/**
 * Whether a source is a u-blox that is made a base.
 *
 * @param source the source
 * @returns true when it is
 */
function isUblox(source: RtkSource): boolean {
  return source.kind === 'serial' && source.base !== undefined && (source.receiver ?? 'ublox') === 'ublox'
}

/**
 * The speeds a u-blox may have that is to be given another.
 *
 * @param source the source
 * @returns the speeds: none when it is not to
 */
function speedsOf(source: RtkSource & { kind: 'serial' }): number[] {
  return isUblox(source) && source.setSpeed === true ? SPEEDS.filter(baud => baud !== source.baud) : []
}

/**
 * How many satellites a message is about, by its kind.
 *
 * @param frame the message
 * @returns that, or nothing for a message that says nothing of them
 */
function countOf(frame: Uint8Array): Record<string, number> {
  const count = satellitesOf(frame)

  return count === undefined ? {} : { [rtcmKind(frame)]: count }
}

/** The corrections. */
export class Rtk {
  private now: RtkState = OFF
  private run: { stop: AbortController, opened: Opened | null } | null = null
  private sequence = 0
  private record: Uint8Array[] = []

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
   * All that came from the source.
   *
   * @returns its bytes
   */
  recorded(): Uint8Array {
    return new Uint8Array(Buffer.concat(this.record))
  }

  /**
   * Keeps what came, for a file; not without an end.
   *
   * @param bytes what came
   */
  private keep(bytes: Uint8Array): void {
    if (this.now.bytes < RECORD_MOST) {
      this.record.push(bytes)
    }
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
    this.record = []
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
   * Gives a u-blox the port's speed, whichever it has, when the source says so.
   *
   * @param source the source
   */
  private async setSpeed(source: RtkSource & { kind: 'serial' }): Promise<void> {
    for (const baud of speedsOf(source)) {
      // eslint-disable-next-line no-await-in-loop -- one after the other
      const opened = await this.parts.ports.open({ path: source.path, baud })
      if (opened.ok) {
        // eslint-disable-next-line no-await-in-loop -- one after the other
        await opened.stream.write(speedSetup(source.baud))
        // eslint-disable-next-line no-await-in-loop -- one after the other
        await delay(SPEED_MS)
        opened.release()
      }
    }
  }

  /**
   * Opens a source on the network.
   *
   * @param source the source
   * @returns the open source
   */
  private async reach(source: Exclude<RtkSource, ToolPort>): Promise<Opened> {
    const { udp, connect } = this.parts
    const stream = await (source.kind === 'udp' ? udp : connect)(source.host, source.port)

    return { stream, release: () => stream.close() }
  }

  /**
   * Opens a source.
   *
   * @param source the source
   * @returns the stream, and what closes it
   */
  private async open(source: RtkSource): Promise<Opened> {
    if (source.kind !== 'serial') {
      return this.reach(source)
    }
    await this.setSpeed(source)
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
      await delay(isUblox(source) ? SETTLE_MS : TEXT_MS)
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

    return isUblox(source) ? bytes => this.hear(ubx.push(bytes)) : () => undefined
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
      this.keep(bytes)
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
    const { messages, dropped, heard, satellites } = this.now
    this.sequence = (this.sequence + 1) % 32
    this.now = {
      ...this.now,
      messages: { ...messages, [kind]: (messages[kind] ?? 0) + 1 },
      heard: { ...heard, [kind]: Date.now() },
      satellites: { ...satellites, ...countOf(frame) },
      dropped: dropped + (parts.length === 0 ? 1 : 0),
    }

    for (const part of parts) {
      // eslint-disable-next-line no-await-in-loop -- in their order
      await this.parts.send(part).catch(() => undefined)
    }
  }
}
