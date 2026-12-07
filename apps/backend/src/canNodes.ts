// The DroneCAN nodes on a bus of the vehicle's (Mission Planner's DroneCAN/UAVCAN): the vehicle forwards the bus's frames over
// MAVLink for as long as it is asked to every few seconds. Nodes say every second that they are there; each is asked what it is.
import type { CanNode, CanParam, CanParamsResult, CanState, ControlOutcome } from '@flight-deck/contract'
import { CanFrame, MavCmd, type MavLinkConnection, delay } from '@flight-deck/mavlink'
import { CommandCall, type Target } from '@flight-deck/vehicle'
import type { CalibrationLink } from './calibration'
import { CanUpdate, UPDATE_WAITS, type UpdateWaits } from './canUpdate'
import {
  Assembler, type Frame, RESTART_REQUEST, SAVE_REQUEST, SERVICES, type Service, type Transfer, infoOf, paramOf, readRequest,
  requestFrames, statusOf, writeRequest,
} from './dronecan'
import { DONE, answerOf, outcomeOfResult, refusal } from './outcomes'

/** A refusal. */
type Refused = Extract<ControlOutcome, { ok: false }>

/** How long it waits. */
interface Waits { between: number, answer: number, update: UpdateWaits }

/** How long it waits (ms): between two askings for the frames, and for a node's answer. */
const WAITS: Waits = { between: 1000, answer: 1000, update: UPDATE_WAITS }

/** How often a node is asked. */
const TRIES = 3
/** The most parameters of a node. */
const MOST = 2000
/** That a frame's number is of 29 bits. */
const EXTENDED = 0x80000000

/**
 * Whether a node took a parameter's value.
 *
 * @param answer its answer, or null without one
 * @param param the parameter
 * @returns true when it did
 */
function took(answer: Uint8Array | null, param: CanParam): boolean {
  const got = answer === null ? null : paramOf(answer)
  const wanted = param.kind === 'real' ? Math.fround(Number(param.value)) : param.value

  return got?.value === wanted
}

/** A bus that is followed. */
interface Run {
  conn: MavLinkConnection
  target: Target
  bus: number
  stopper: AbortController
  undo: () => void
}

/** The nodes. */
export class CanNodes {
  private run: Run | null = null
  private readonly nodes = new Map<number, CanNode>()
  private readonly waiters = new Map<string, (payload: Uint8Array) => void>()
  private transfer = 0
  private starting = false
  private update: { node: number, done: number, work: CanUpdate } | null = null

  /**
   * The nodes.
   *
   * @param link the link to the vehicle
   * @param tell hears which there are
   * @param waits how long it waits
   */
  constructor(
    private readonly link: CalibrationLink,
    private readonly tell: (state: CanState) => void,
    private readonly waits: Waits = WAITS,
  ) {}

  /** Tells which nodes there are. */
  private say(): void {
    const update = this.update === null ? undefined : { node: this.update.node, done: this.update.done }
    this.tell({ bus: this.run?.bus ?? null, nodes: [...this.nodes.values()].sort((a, b) => a.id - b.id), update })
  }

  /**
   * Whether the vehicle is known to be disarmed.
   *
   * @returns true when it is
   */
  private disarmed(): boolean {
    return this.link.vehicle().heartbeat?.armed === false
  }

  /**
   * Why nothing can be begun.
   *
   * @returns the message, or null
   */
  private unable(): string | null {
    if (this.starting || this.update !== null) {
      return 'can.reason.busy'
    }

    return this.disarmed() ? null : 'can.reason.armed'
  }

  /**
   * Follows a bus.
   *
   * @param bus the bus (1 or 2)
   * @returns how it went
   */
  async start(bus: number): Promise<ControlOutcome> {
    const why = this.unable()
    if (why !== null) {
      return refusal(why)
    }
    this.starting = true

    try {
      await this.stop()

      return await this.begin(bus)
    } finally {
      this.starting = false
    }
  }

  /**
   * Asks for a bus's frames.
   *
   * @param bus the bus
   * @returns how it went
   */
  private async begin(bus: number): Promise<ControlOutcome> {
    const at = this.link.connection()
    if (at === null) {
      return refusal('vehicle.notConnected')
    }
    const outcome = outcomeOfResult(await answerOf(() => new CommandCall(at.conn, at.target).run(MavCmd.CAN_FORWARD, [bus])))

    if (outcome.ok) {
      this.follow(at.conn, at.target, bus)
    }

    return outcome
  }

  /**
   * Follows a bus whose frames come.
   *
   * @param conn the connection
   * @param target the vehicle
   * @param bus the bus
   */
  private follow(conn: MavLinkConnection, target: Target, bus: number): void {
    const assembler = new Assembler()
    const stopper = new AbortController()
    const listener = conn.on(({ message, packet }) => {
      if (message instanceof CanFrame && packet.header.sysid === target.system && message.bus === bus - 1) {
        const data = Uint8Array.from(message.data.slice(0, message.len))
        this.hear(assembler.add({ id: message.id & 0x1fffffff, data }))
      }
    })
    const unhook = conn.onClose(() => {
      this.end()

      return Promise.resolve()
    })
    const undo = (): void => {
      conn.off(listener)
      unhook()
    }
    this.run = { conn, target, bus, stopper, undo }
    this.say()
    void this.keep(this.run)
  }

  /**
   * Goes on asking for the frames, and what the nodes are that did not say yet.
   *
   * @param run the bus
   */
  private async keep(run: Run): Promise<void> {
    const call = new CommandCall(run.conn, run.target)

    while (!run.stopper.signal.aborted) {
      // eslint-disable-next-line no-await-in-loop -- one after the other
      await delay(this.waits.between, run.stopper.signal).catch(() => undefined)

      if (!run.stopper.signal.aborted) {
        // eslint-disable-next-line no-await-in-loop -- one after the other
        await Promise.all([answerOf(() => call.run(MavCmd.CAN_FORWARD, [run.bus])), this.askNames()])
      }
    }
    await answerOf(() => call.run(MavCmd.CAN_FORWARD, [0]))
  }

  /** Asks the nodes without a name what they are. */
  private async askNames(): Promise<void> {
    const unknown = [...this.nodes.values()].filter(node => node.name === '')

    await Promise.all(unknown.map(async ({ id }) => {
      const answer = await this.once(id, SERVICES.info, new Uint8Array(0))
      const info = answer === null ? null : infoOf(answer)
      const node = this.nodes.get(id)
      if (info !== null && node !== undefined) {
        this.nodes.set(id, { ...node, ...info })
        this.say()
      }
    }))
  }

  /**
   * Takes a transfer.
   *
   * @param transfer the transfer, or null for none
   */
  private hear(transfer: Transfer | null): void {
    if (transfer !== null) {
      this.update?.work.hear(transfer)
      this.take(transfer)
    }
  }

  /**
   * Takes a transfer that is one.
   *
   * @param transfer the transfer
   */
  private take(transfer: Transfer): void {
    if (transfer.kind === 'status') {
      this.met(transfer)
    } else if (transfer.kind === 'answer') {
      this.answered(transfer)
    }
  }

  /**
   * Takes an answer.
   *
   * @param transfer the answer
   */
  private answered(transfer: Transfer): void {
    this.waiters.get(`${transfer.source}.${transfer.service}.${transfer.transfer}`)?.(transfer.payload)
  }

  /**
   * Takes a node's status.
   *
   * @param transfer the status
   */
  private met(transfer: Transfer): void {
    const { source: id, payload } = transfer
    const status = statusOf(payload)
    const known = this.nodes.get(id) ?? { name: '', software: '', hardware: '' }

    if (status !== null) {
      this.nodes.set(id, { ...known, id, ...status })
      this.say()
    }
  }

  /**
   * Asks a node once.
   *
   * @param node the node
   * @param service what is asked
   * @param payload the request
   * @returns the answer, or null without one
   */
  private async once(node: number, service: Service, payload: Uint8Array): Promise<Uint8Array | null> {
    const { run } = this
    if (run === null) {
      return null
    }
    this.transfer = (this.transfer + 1) & 31
    const { transfer } = this
    const key = `${node}.${service.id}.${transfer}`
    const answer = new Promise<Uint8Array | null>(resolve => {
      this.waiters.set(key, resolve)
      setTimeout(() => resolve(null), this.waits.answer)
    })
    await this.send(run, requestFrames(node, service, transfer, payload))
    const got = await answer
    this.waiters.delete(key)

    return got
  }

  /**
   * Sends frames on a bus.
   *
   * @param run the bus
   * @param frames the frames
   */
  private async send(run: Run, frames: Frame[]): Promise<void> {
    for (const frame of frames) {
      const message = Object.assign(new CanFrame(), {
        targetSystem: run.target.system, targetComponent: run.target.component, bus: run.bus - 1, len: frame.data.length,
        id: (frame.id | EXTENDED) >>> 0, data: [...frame.data, ...new Uint8Array(8 - frame.data.length)],
      })
      // eslint-disable-next-line no-await-in-loop -- in their order
      await run.conn.send(message).catch(() => undefined)
    }
  }

  /**
   * Asks a node, a few times.
   *
   * @param node the node
   * @param service what is asked
   * @param payload the request
   * @returns the answer, or null without one
   */
  private async ask(node: number, service: Service, payload: Uint8Array): Promise<Uint8Array | null> {
    for (let i = 0; i < TRIES; i++) {
      // eslint-disable-next-line no-await-in-loop -- one after the other
      const answer = await this.once(node, service, payload)
      if (answer !== null) {
        return answer
      }
    }

    return null
  }

  /**
   * Reads a node's parameters.
   *
   * @param node the node
   * @returns them, or why not
   */
  async params(node: number): Promise<CanParamsResult> {
    const params: CanParam[] = []

    for (let i = 0; i < MOST; i++) {
      // eslint-disable-next-line no-await-in-loop -- one after the other
      const answer = await this.ask(node, SERVICES.param, readRequest(i))
      if (answer === null) {
        return refusal('can.reason.silent') as Refused
      }
      const param = paramOf(answer)
      if (param === null) {
        break
      }
      params.push(param)
    }

    return { ok: true, params }
  }

  /**
   * Sets parameters of a node, and has it keep them.
   *
   * @param node the node
   * @param params the parameters
   * @returns how it went
   */
  async write(node: number, params: readonly CanParam[]): Promise<ControlOutcome> {
    if (!this.disarmed()) {
      return refusal('can.reason.armed')
    }

    for (const param of params) {
      // eslint-disable-next-line no-await-in-loop -- one after the other
      const answer = await this.ask(node, SERVICES.param, writeRequest(param))
      if (!took(answer, param)) {
        return refusal('can.reason.refused', { name: param.name })
      }
    }

    return this.save(node)
  }

  /**
   * Has a node keep its parameters.
   *
   * @param node the node
   * @returns how it went
   */
  private async save(node: number): Promise<ControlOutcome> {
    const kept = await this.ask(node, SERVICES.save, SAVE_REQUEST)

    // The answer's last bit says whether it did.
    return kept !== null && kept.slice(6).some(byte => byte !== 0) ? DONE : refusal('can.reason.notKept')
  }

  /**
   * Restarts a node.
   *
   * @param node the node
   * @returns how it went
   */
  async restart(node: number): Promise<ControlOutcome> {
    if (!this.disarmed()) {
      return refusal('can.reason.armed')
    }
    const answer = await this.once(node, SERVICES.restart, RESTART_REQUEST)

    // It may restart before it answers.
    return answer?.[0] === 0 ? refusal('can.reason.noRestart') : DONE
  }

  /**
   * Replaces a node's firmware.
   *
   * @param node the node
   * @param data the firmware
   * @returns how it went
   */
  async replace(node: number, data: Uint8Array): Promise<ControlOutcome> {
    const { run } = this
    const why = this.objection(data)
    if (run === null || why !== null) {
      return refusal(why ?? 'can.reason.off')
    }

    try {
      return await this.workOn(run, node, data).run()
    } finally {
      this.update = null
      this.forgetName(node)
      this.say()
    }
  }

  /**
   * Why no firmware is replaced.
   *
   * @param data the firmware
   * @returns the message, or null
   */
  private objection(data: Uint8Array): string | null {
    return this.unable() ?? (data.length === 0 ? 'can.reason.empty' : null)
  }

  /**
   * Begins to replace a node's firmware.
   *
   * @param run the bus
   * @param node the node
   * @param data the firmware
   * @returns the replacing
   */
  private workOn(run: Run, node: number, data: Uint8Array): CanUpdate {
    const work = new CanUpdate({
      node, data, waits: this.waits.update, alive: () => this.run === run,
      ask: payload => this.once(node, SERVICES.update, payload), send: frames => this.send(run, frames),
      tell: done => {
        this.update = { node, done, work }
        this.say()
      },
    })
    this.update = { node, done: 0, work }
    this.say()

    return work
  }

  /**
   * Has a node asked anew what it is.
   *
   * @param id the node
   */
  private forgetName(id: number): void {
    const node = this.nodes.get(id)
    if (node !== undefined) {
      this.nodes.set(id, { ...node, name: '' })
    }
  }

  /** It ended. */
  private end(): void {
    this.run?.stopper.abort()
    this.run?.undo()
    this.run = null
    this.nodes.clear()
    this.say()
  }

  /**
   * Follows the bus no more.
   *
   * @returns done
   */
  stop(): Promise<ControlOutcome> {
    this.end()

    return Promise.resolve(DONE)
  }
}
