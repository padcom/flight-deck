// The OSD's two screens of parameters (5 and 6), which the sticks change in flight: which parameter each of the nine rows has.
import type { ControlOutcome, OsdSlot, OsdSlotSet, OsdSlots as Slots } from '@flight-deck/contract'
import {
  OsdParamConfig, OsdParamConfigError, OsdParamConfigReply, OsdParamShowConfig, OsdParamShowConfigReply,
} from '@flight-deck/mavlink'
import type { VehicleLink } from './link'
import { DONE, refusal } from './outcomes'

/** The rows of a screen. */
const ROWS = 9

/** How long an answer is waited for (ms), and how often it is asked for. */
const [WAIT_MS, TRIES] = [1000, 3]

/** A question. */
type Question = OsdParamConfig | OsdParamShowConfig

/** An answer. */
type Reply = OsdParamConfigReply | OsdParamShowConfigReply

/** The rows of the screens. */
export class OsdSlots {
  private lastId = 0

  /**
   * The rows.
   *
   * @param link the link
   * @param wait how long an answer is waited for (ms)
   */
  constructor(private readonly link: Pick<VehicleLink, 'connection'>, private readonly wait = WAIT_MS) {}

  /**
   * Asks the vehicle for something.
   *
   * @param message the question
   * @param kind the kind of its answer
   * @param tries how often it is asked
   * @returns the answer, or null when none came
   */
  private async ask<T extends Reply>(message: Question, kind: new () => T, tries = TRIES): Promise<T | null> {
    const at = this.link.connection()
    if (at === null) {
      return null
    }
    this.lastId += 1
    Object.assign(message, {
      requestId: this.lastId, targetSystem: at.target.system, targetComponent: at.target.component,
    })
    const heard = at.conn.waitFor(({ message: m }) => m instanceof kind && m.requestId === message.requestId, this.wait)
    await at.conn.send(message)
    const answer = await heard

    return answer === null ? this.again(message, kind, tries - 1) : answer.message as T
  }

  /**
   * Asks again, if it may.
   *
   * @param message the question
   * @param kind the kind of its answer
   * @param tries how often it may still be asked
   * @returns the answer, or null when none came
   */
  private again<T extends Reply>(message: Question, kind: new () => T, tries: number): Promise<T | null> {
    return tries > 0 ? this.ask(message, kind, tries) : Promise.resolve(null)
  }

  /**
   * One row.
   *
   * @param screen its screen
   * @param index which, from 1
   * @returns the row; null when the vehicle says nothing
   */
  private async row(screen: number, index: number): Promise<OsdSlot | null> {
    const question = Object.assign(new OsdParamShowConfig(), { osdScreen: screen, osdIndex: index })
    const answer = await this.ask(question, OsdParamShowConfigReply)
    if (answer === null) {
      return null
    }
    const { paramId, configType: type, minValue: min, maxValue: max, increment } = answer
    const name = answer.result === OsdParamConfigError.SUCCESS ? paramId : ''

    return { index, name, type, min, max, increment }
  }

  /**
   * Reads a screen.
   *
   * @param screen the screen: 5 or 6
   * @returns its rows, or why not
   */
  async read(screen: number): Promise<Slots> {
    const slots: OsdSlot[] = []
    for (let index = 1; index <= ROWS; index += 1) {
      // eslint-disable-next-line no-await-in-loop -- one after the other
      const slot = await this.row(screen, index)
      if (slot === null) {
        return refusal('osd.reason.silent') as Extract<ControlOutcome, { ok: false }>
      }
      slots.push(slot)
    }

    return { ok: true, slots }
  }

  /**
   * Gives a row its parameter.
   *
   * @param slot the row, and what it is to have
   * @returns how it went
   */
  async set(slot: OsdSlotSet): Promise<ControlOutcome> {
    const { screen: osdScreen, index: osdIndex, name: paramId, type: configType, min: minValue, max: maxValue, increment } = slot
    const answer = await this.ask(Object.assign(new OsdParamConfig(), {
      osdScreen, osdIndex, paramId, configType, minValue, maxValue, increment,
    }), OsdParamConfigReply)
    if (answer === null) {
      return refusal('osd.reason.silent')
    }

    return answer.result === OsdParamConfigError.SUCCESS ? DONE : refusal('osd.reason.refused', { name: paramId })
  }
}
