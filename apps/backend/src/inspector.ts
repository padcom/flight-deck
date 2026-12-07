// The messages of the link (Mission Planner's MAVLink Inspector): which come, how often, and what the last of each says.
import type { ControlOutcome, HeardMessage } from '@flight-deck/contract'
import { MavCmd, type MavLinkData, type MavLinkPacketField, type Received } from '@flight-deck/mavlink'
import { CommandCall } from '@flight-deck/vehicle'
import type { VehicleLink } from './link'
import { DONE, answerOf, outcomeOfResult, refusal } from './outcomes'
import { Tap } from './tap'

/** How often they are told (ms). */
const TELL_MS = 250

/** How much the last quarter of a second counts in the rate. */
const SHARE = 0.16

/** One kind of message. */
interface Kind {
  /** Who sent it. */
  system: number
  /** Which part of them. */
  component: number
  /** Its number. */
  id: number
  /** Whether it is sent to the vehicle. */
  sent: boolean
  /** The last one; null when it is not known. */
  message: MavLinkData | null
  /** How many came. */
  count: number
  /** How many came since they were told. */
  fresh: number
  /** How many come a second. */
  hz: number
  /** How long one is (bytes). */
  size: number
}

/**
 * The text of a field's value.
 *
 * @param value the value
 * @returns the text
 */
function textOf(value: unknown): string {
  if (Array.isArray(value)) {
    return value.map(textOf).join(' ')
  }

  return typeof value === 'number' && !Number.isInteger(value) ? String(Number(value.toPrecision(7))) : String(value)
}

/**
 * The fields of a message.
 *
 * @param message the message
 * @param fields what they are
 * @returns their names, values and units
 */
function fieldsOf(message: object, fields: readonly MavLinkPacketField[]): HeardMessage['fields'] {
  return fields.map(({ source, name, units }) => [source, textOf((message as Record<string, unknown>)[name]), units])
}

/** The inspector. */
export class Inspector {
  private readonly kinds = new Map<string, Kind>()
  private readonly tap: Tap
  private timer: NodeJS.Timeout | undefined = undefined
  private toldAt = 0

  /**
   * The inspector.
   *
   * @param link the link
   * @param tell hears the messages
   */
  constructor(
    private readonly link: Pick<VehicleLink, 'connection'>, private readonly tell: (messages: HeardMessage[]) => void,
  ) {
    this.tap = new Tap(link, r => this.hear(r), (message, bytes) => this.hearSent(message, bytes))
  }

  /**
   * Begins to look, or ends.
   *
   * @param on whether to look
   * @returns done
   */
  look(on: boolean): ControlOutcome {
    clearInterval(this.timer)
    this.kinds.clear()
    this.tap.stop()

    if (on) {
      this.toldAt = performance.now()
      this.tap.follow()
      this.timer = setInterval(() => this.round(), TELL_MS)
    }

    return DONE
  }

  /**
   * Asks the vehicle for a message.
   *
   * @param id the message
   * @param hz how many a second (0: as it likes; -1: none)
   * @returns how it went
   */
  async rate(id: number, hz: number): Promise<ControlOutcome> {
    const to = this.link.connection()
    if (to === null) {
      return refusal('vehicle.notConnected')
    }
    const interval = hz > 0 ? Math.round(1e6 / hz) : Math.sign(hz)

    const call = new CommandCall(to.conn, to.target)

    return outcomeOfResult(await answerOf(() => call.run(MavCmd.SET_MESSAGE_INTERVAL, [id, interval])))
  }

  /**
   * Notes a message.
   *
   * @param r the message
   */
  private hear(r: Received): void {
    const { sysid: system, compid: component, msgid: id } = r.packet.header
    this.take({ system, component, id, message: r.message, size: r.packet.buffer.length, sent: false })
  }

  /**
   * Hears a message that is sent.
   *
   * @param message the message
   * @param size how long it is (bytes)
   */
  private hearSent(message: MavLinkData, size: number): void {
    const { sysid: system, compid: component } = this.tap.conn!.protocol
    this.take({ system, component, id: message.info().id, message, size, sent: true })
  }

  /**
   * Counts a message.
   *
   * @param last the message
   */
  private take(last: Omit<Kind, 'count' | 'fresh' | 'hz'>): void {
    const key = [last.sent, last.system, last.component, last.id].join('.')
    const { count, fresh, hz } = this.kinds.get(key) ?? { count: 0, fresh: 0, hz: 0 }
    this.kinds.set(key, { ...last, count: count + 1, fresh: fresh + 1, hz })
  }

  /** Tells the messages. */
  private round(): void {
    if (this.tap.follow()) {
      this.kinds.clear()
    }
    const now = performance.now()
    const seconds = Math.max(0.001, (now - this.toldAt) / 1000)
    this.toldAt = now
    this.kinds.forEach(kind => {
      const rate = kind.fresh / seconds
      kind.hz = kind.count === kind.fresh ? rate : kind.hz + (rate - kind.hz) * SHARE
      kind.fresh = 0
    })
    this.tell([...this.kinds.values()].map(kind => this.said(kind)).sort((a, b) => (
      Number(a.sent) - Number(b.sent) || a.system - b.system || a.component - b.component || a.name.localeCompare(b.name)
    )))
  }

  /**
   * A kind of message as it is told.
   *
   * @param kind the kind
   * @returns it
   */
  private said(kind: Kind): HeardMessage {
    const { system, component, id, sent, message, count, hz } = kind
    const info = this.tap.conn!.registry.get(id)
    const [name, fields] = info === null ? [`#${id}`, []] : [info.name, fieldsOf(message!, info.fields)]

    return { system, component, id, sent, name, count, hz, bytes: hz * kind.size, fields }
  }
}
