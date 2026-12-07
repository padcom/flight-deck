// The vehicle's components other than its autopilot (a gimbal, a camera), and their parameters. They are never flown with: the
// vehicle that is selected stays the autopilot, so that what may be done in the air is still judged by that.
import type { Component, ComponentParams, ControlOutcome, ParamSetOutcome } from '@flight-deck/contract'
import { Heartbeat, MavComponent, MavType, type Received } from '@flight-deck/mavlink'
import type { VehicleLink } from './link'
import type { Target } from '@flight-deck/vehicle'
import { DONE, refusal } from './outcomes'
import { VehicleParams } from './params'
import { Tap } from './tap'

/** The autopilot's id. */
const AUTOPILOT = 1

/** How often it is looked whether the link is another (ms). */
const EVERY_MS = 1000

/**
 * Whether a message is the heartbeat of a component other than an autopilot or a ground station.
 *
 * @param received the message
 * @returns whether it is
 */
function isComponent(received: Received): boolean {
  const { message, packet } = received

  return message instanceof Heartbeat && message.type !== MavType.GCS && packet.header.compid !== AUTOPILOT
}

/**
 * What MAVLink calls a component.
 *
 * @param id its id
 * @returns the name ('' for none)
 */
function nameOf(id: number): string {
  return MavComponent.nameOf(id) ?? ''
}

/** What hears of them. */
export interface ComponentsListener {
  /** The components heard. */
  list(components: Component[]): void
  /** The parameters of the one that is read. */
  params(params: ComponentParams): void
}

/** The components. */
export class Components {
  private readonly tap: Tap
  private readonly heard = new Map<number, Component>()
  private read: { of: Target, params: VehicleParams } | null = null

  /**
   * They.
   *
   * @param link the link
   * @param listener hears of them
   * @param every how often it is looked whether the link is another (ms)
   */
  constructor(
    private readonly link: Pick<VehicleLink, 'connection'>, private readonly listener: ComponentsListener, every = EVERY_MS,
  ) {
    this.tap = new Tap(link, received => this.hear(received))
    setInterval(() => this.round(), every).unref()
  }

  /** Follows the link: the components of another one are others. */
  private round(): void {
    if (this.tap.follow()) {
      this.read?.params.stop()
      this.read = null
      this.heard.clear()
      this.listener.list([])
    }
  }

  /**
   * Hears a component's heartbeat.
   *
   * @param received what was received
   */
  private hear(received: Received): void {
    const { compid, sysid } = received.packet.header
    const at = this.link.connection()

    if (at?.target.system === sysid && isComponent(received)) {
      this.add(compid)
    }
  }

  /**
   * Adds a component, when it wasn't heard before.
   *
   * @param id its id
   */
  private add(id: number): void {
    if (!this.heard.has(id)) {
      this.heard.set(id, { id, name: nameOf(id) })
      this.listener.list([...this.heard.values()].sort((a, b) => a.id - b.id))
    }
  }

  /**
   * Tells the parameters of the component that is read.
   *
   * @param of whose they are
   */
  private tell(of: Target): void {
    if (this.read?.of === of) {
      const { params } = this.read
      this.listener.params({ component: of.component, state: params.state(), params: params.list() })
    }
  }

  /**
   * Reads a component's parameters.
   *
   * @param component its id
   * @returns whether that began
   */
  start(component: number): ControlOutcome {
    const at = this.link.connection()
    if (at === null || !this.heard.has(component)) {
      return refusal('component.reason.silent')
    }
    this.read?.params.stop()

    const of = { system: at.target.system, component }
    const params = new VehicleParams(at.conn, of, { state: () => this.tell(of), changed: () => this.tell(of) })
    this.read = { of, params }
    void params.download()

    return DONE
  }

  /**
   * Sets a parameter of the component that was read last.
   *
   * @param name its name
   * @param value its value
   * @returns how it went
   */
  set(name: string, value: number): ParamSetOutcome | Promise<ParamSetOutcome> {
    return this.read?.params.set(name, value) ?? { ok: false, reasonKey: 'component.reason.silent' }
  }
}
