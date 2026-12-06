// Flying with a joystick (Mission Planner's Joystick): the sticks' positions, sent on to the vehicle as its radio's channels
// (RC_CHANNELS_OVERRIDE, packages/vehicle's rcoverride.ts, which says what it means). The vehicle takes them only from its
// ground station's system id (255 unless it was changed), so the link takes that id when the joystick is first started. It
// is taken on the ground alone, and kept until the link is closed: a vehicle whose ground station goes silent may act on it
// (GCS failsafe).
import type { ControlOutcome, JoystickState } from '@flight-deck/contract'
import type { MavLinkConnection } from '@flight-deck/mavlink'
import { ParamEncoding, ParamRead, RcOverride, type Target } from '@flight-deck/vehicle'
import type { CalibrationLink } from './calibration'
import { DONE, answerOf, refusal } from './outcomes'

/** How often it looks whether the sticks are still sent (ms). */
const WATCH_MS = 100

/** Where a vehicle keeps its ground station's id: ArduPilot's name since 4.7, and before. */
const GCS_IDS = ['MAV_GCS_SYSID', 'SYSID_MYGCS']

/** A run. */
interface Run { over: RcOverride, timer: NodeJS.Timeout }

/** A vehicle to be flown. */
interface Flown { conn: MavLinkConnection, target: Target, armed: boolean }

/** The joystick. */
export class Joystick {
  private run: Run | null = null
  private starting = false

  /**
   * The joystick.
   *
   * @param link the link
   * @param tell hears it start and stop
   */
  constructor(private readonly link: CalibrationLink, private readonly tell: (state: JoystickState) => void) {}

  /**
   * A parameter of the vehicle.
   *
   * @param at the vehicle
   * @param names its names, of which the vehicle has one
   * @returns its value, or null when it has none
   */
  private async read(at: Flown, names: readonly string[]): Promise<number | null> {
    for (const name of names) {
      const read = new ParamRead(at.conn, at.target, ParamEncoding.CCast, { timeoutMs: 700, retries: 1 })
      // eslint-disable-next-line no-await-in-loop -- the next name only when there is none of this
      const value = await answerOf(async () => (await read.run(name)).value.value)
      if (value !== null) {
        return value
      }
    }

    return null
  }

  /**
   * The vehicle there is.
   *
   * @returns it, or null
   */
  private flown(): Flown | null {
    const at = this.link.connection()
    const { heartbeat } = this.link.vehicle()

    return at === null || heartbeat === null ? null : { ...at, armed: heartbeat.armed }
  }

  /**
   * Starts sending the sticks, which have to be given (`sticks`) all the time.
   *
   * @returns how it went
   */
  start(): Promise<ControlOutcome> {
    const at = this.flown()
    if (at === null) {
      return Promise.resolve(refusal('vehicle.notConnected'))
    }

    return this.run !== null || this.starting ? Promise.resolve(refusal('joystick.reason.running')) : this.startNow(at)
  }

  /**
   * Starts sending the sticks.
   *
   * @param at the vehicle
   * @returns how it went
   */
  private async startNow(at: Flown): Promise<ControlOutcome> {
    this.starting = true

    try {
      return await this.prepare(at) ?? this.begin(at)
    } finally {
      this.starting = false
    }
  }

  /**
   * Makes sure that the vehicle takes the sticks, and that it lets go of them when they stop coming.
   *
   * @param at the vehicle
   * @returns why it must not be flown, or null when it may
   */
  private async prepare(at: Flown): Promise<ControlOutcome | null> {
    const time = await this.read(at, ['RC_OVERRIDE_TIME'])
    const id = await this.read(at, GCS_IDS)
    if (time === null || id === null) {
      return refusal('joystick.reason.unknown')
    }

    return time > 0 ? this.takeId(at, id) : refusal('joystick.reason.overrideTime', { time })
  }

  /**
   * Takes the id the vehicle listens to.
   *
   * @param at the vehicle
   * @param id the id
   * @returns why it must not be taken, or null once it is
   */
  private takeId(at: Flown, id: number): ControlOutcome | null {
    const { protocol } = at.conn
    if (protocol.sysid === id) {
      return null
    }
    if (this.flown()?.armed !== false) {
      return refusal('joystick.reason.armed')
    }
    protocol.sysid = id

    return null
  }

  /**
   * Starts sending.
   *
   * @param at the vehicle
   * @returns done
   */
  private begin(at: Flown): ControlOutcome {
    const over = new RcOverride(at.conn, at.target)
    over.start()
    const timer = setInterval(() => {
      if (!over.running) {
        this.ended(over.why === 'silent' ? 'joystick.reason.silent' : 'joystick.reason.ended')
      }
    }, WATCH_MS)
    this.run = { over, timer }
    this.tell({ on: true })

    return DONE
  }

  /**
   * It ended.
   *
   * @param reasonKey why, when it was not the user
   */
  private ended(reasonKey?: string): void {
    clearInterval(this.run?.timer)
    this.run = null
    this.tell(reasonKey === undefined ? { on: false } : { on: false, reasonKey })
  }

  /**
   * Takes the sticks' positions.
   *
   * @param pulses the pulse of each channel (µs; -1 leaves it to the radio)
   * @returns whether they are sent
   */
  sticks(pulses: number[]): ControlOutcome {
    if (this.run === null) {
      return refusal('joystick.reason.off')
    }
    try {
      this.run.over.set(pulses)

      return DONE
    } catch (error) {
      return refusal('joystick.reason.pulses', { why: String(error) })
    }
  }

  /**
   * Gives the vehicle back to the radio.
   *
   * @returns whether it was told
   */
  async stop(): Promise<ControlOutcome> {
    const over = this.run?.over
    if (over === undefined) {
      return DONE
    }
    this.ended()
    await over.release()

    return over.releaseFailed ? refusal('joystick.reason.notReleased') : DONE
  }
}
