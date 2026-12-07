// The vehicle's transponder (Mission Planner's Transponder tab): what it says of itself, and what it is told to send.
import type { ControlOutcome, TransponderSetup, TransponderState } from '@flight-deck/contract'
import {
  type Received, UavionixAdsbOutControl, UavionixAdsbOutControlState as Control, UavionixAdsbOutStatus,
  UavionixAdsbOutStatusFault as Fault, UavionixAdsbOutStatusState as State,
} from '@flight-deck/mavlink'
import type { VehicleLink } from './link'
import { DONE, refusal } from './outcomes'
import { Tap } from './tap'

/** How long what it said is good for (ms). */
const FRESH_MS = 5000

/** How often it is looked whether it still says something (ms). */
const EVERY_MS = 1000

/** A height that isn't known. */
const NO_HEIGHT = 0x7FFF_FFFF

/** The bit of 1090ES, which is the same in both messages. */
const { UAVIONIX_ADSB_OUT_CONTROL_STATE_1090ES_TX_ENABLED: ES } = Control

/** The modes, by their bits. */
const MODES: readonly (readonly [bit: number, name: string])[] = [
  [State.MODE_A_ENABLED, 'A'], [State.MODE_C_ENABLED, 'C'], [State.MODE_S_ENABLED, 'S'], [ES, 'ES'],
]

/** What may be wrong, by its bit. */
const FAULTS: readonly (readonly [bit: number, key: string])[] = [
  [Fault.STATUS_MESSAGE_UNAVAIL, 'transponder.fault.silent'],
  [Fault.GPS_NO_POS, 'transponder.fault.place'],
  [Fault.GPS_UNAVAIL, 'transponder.fault.gps'],
  [Fault.TX_SYSTEM_FAIL, 'transponder.fault.sending'],
  [Fault.MAINT_REQ, 'transponder.fault.maintenance'],
]

/** What it is told to send, by the mode. */
const ON = Control.MODE_A_ENABLED | Control.MODE_S_ENABLED | ES
const STATES = { standby: 0, on: ON, altitude: ON | Control.MODE_C_ENABLED } as const

/** The bits of the modes, which are the same in both messages. */
const MODE_BITS = STATES.altitude

/**
 * What a transponder says of itself.
 *
 * @param m its message
 * @returns how it is
 */
function stateOf(m: UavionixAdsbOutStatus): TransponderState {
  const named = (bits: number, names: readonly (readonly [number, string])[]): string[] => (
    names.filter(([bit]) => (bits & bit) !== 0).map(([, name]) => name))

  return {
    squawk: String(m.squawk).padStart(4, '0'), flight: m.flightId.trim(), modes: named(m.state, MODES),
    ident: (m.state & State.IDENT_ACTIVE) !== 0, ground: (m.state & State.ON_GROUND) !== 0,
    integrity: m.NICNACp & 15, accuracy: m.NICNACp >> 4, faults: named(m.fault, FAULTS),
  }
}

/**
 * Whether a transponder can send something.
 *
 * @param setup what
 * @returns whether it can
 */
function sound(setup: TransponderSetup): boolean {
  return /^[0-7]{4}$/u.test(setup.squawk) && /^[0-9A-Z ]{0,8}$/u.test(setup.flight)
}

/** The transponder. */
export class Transponder {
  private readonly tap: Tap
  private heardAt: number | null = null
  private bits = 0

  /**
   * It.
   *
   * @param link the link
   * @param tell hears how it is
   * @param every how often it is looked whether it still says something (ms)
   */
  constructor(
    private readonly link: Pick<VehicleLink, 'connection'>,
    private readonly tell: (state: TransponderState | null) => void,
    every = EVERY_MS,
  ) {
    this.tap = new Tap(link, received => this.hear(received))
    setInterval(() => this.round(), every).unref()
  }

  /** Listens to the link, and says when nothing is heard any more. */
  private round(): void {
    const other = this.tap.follow()
    const old = this.heardAt !== null && Date.now() - this.heardAt > FRESH_MS
    if (other || old) {
      this.heardAt = null
      this.bits = 0
      this.tell(null)
    }
  }

  /**
   * Hears what it says.
   *
   * @param received what was received
   */
  private hear(received: Received): void {
    if (received.message instanceof UavionixAdsbOutStatus) {
      this.heardAt = Date.now()
      this.bits = received.message.state & MODE_BITS
      this.tell(stateOf(received.message))
    }
  }

  /**
   * Tells it what to send.
   *
   * @param setup what
   * @returns how it went
   */
  async set(setup: TransponderSetup): Promise<ControlOutcome> {
    const at = this.link.connection()
    if (!sound(setup)) {
      return refusal('transponder.reason.text')
    }
    if (at === null) {
      return refusal('transponder.reason.link')
    }
    // (an ident goes on sending what it sends)
    const state = setup.mode === 'ident' ? this.bits | Control.IDENT_BUTTON_ACTIVE : STATES[setup.mode]
    await at.conn.send(Object.assign(new UavionixAdsbOutControl(), {
      state, squawk: Number(setup.squawk), flightId: setup.flight.padEnd(8), baroAltMSL: NO_HEIGHT,
    }))

    return DONE
  }
}
