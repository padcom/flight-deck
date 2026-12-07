// The messages of the link (Mission Planner's MAVLink Inspector): which come, how often, and what the last of each says.
import type { ControlOutcome, HeardMessage } from '@flight-deck/contract'
import { MavCmd, type MavLinkPacketField, type Received } from '@flight-deck/mavlink'
import { CommandCall } from '@flight-deck/vehicle'
import type { VehicleLink } from './link'
import { DONE, answerOf, outcomeOfResult, refusal } from './outcomes'
import { Tap } from './tap'

/** How often they are told (ms). */
const TELL_MS = 500

/** How much the last half second counts in the rate. */
const SHARE = 0.3

/** One kind of message. */
interface Kind {
  /** The last one. */
  last: Received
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
    this.tap = new Tap(link, r => this.hear(r))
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
    const { sysid, compid, msgid } = r.packet.header
    const key = `${sysid}.${compid}.${msgid}`
    const { count, fresh, hz } = this.kinds.get(key) ?? { count: 0, fresh: 0, hz: 0 }
    this.kinds.set(key, { last: r, count: count + 1, fresh: fresh + 1, hz, size: r.packet.buffer.length })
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
      a.system - b.system || a.component - b.component || a.name.localeCompare(b.name)
    )))
  }

  /**
   * A kind of message as it is told.
   *
   * @param kind the kind
   * @returns it
   */
  private said(kind: Kind): HeardMessage {
    const { packet: { header }, message } = kind.last
    const info = this.tap.conn!.registry.get(header.msgid)
    const [name, fields] = info === null ? [`#${header.msgid}`, []] : [info.name, fieldsOf(message!, info.fields)]

    return {
      system: header.sysid, component: header.compid, id: header.msgid, name, count: kind.count, hz: kind.hz,
      bytes: kind.hz * kind.size, fields,
    }
  }
}
