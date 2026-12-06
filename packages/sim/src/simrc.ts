// RC_CHANNELS_OVERRIDE as the simulated autopilot takes it (ArduPilot: libraries/GCS_MAVLink/GCS_Common.cpp
// `handle_rc_channels_override`, libraries/RC_Channel/RC_Channel.cpp `set_override`, checked against Copter SITL):
//  - the SENDER must be a ground station the vehicle knows: its system id from MAV_GCS_SYSID to MAV_GCS_SYSID_HI
//    (`gcsLow` .. `gcsHigh`; a high of 0 is the low one alone: 255 to 255 by default). A frame from another sender has
//    no effect (`refused` counts them).
//  - channels 1 to 8: 65535 leaves the channel as it is, 0 RELEASES it (an override of 0 is no override), any other
//    value is the pulse (µs) the channel has from now on. Channels 9 to 16: 0 or 65535 leave it, 65534 RELEASES it, any
//    other value is the pulse. Channels 17 and 18 (the MAVLink 2 extension) are not read.
//  - an override lasts `overrideTimeMs` (RC_OVERRIDE_TIME, 3 s by default) from the frame that set it, PER CHANNEL: a
//    frame that leaves a channel as it is does not renew it. 0 turns every override off; a negative time is "never
//    expires" (a vehicle that must never be left like that: the helper refuses to be used with one, see rcoverride.ts).
//  - `pulses()` is what RC_CHANNELS says: the override of a channel while it lasts, else the radio's own pulse (`base`).
// What a test reads: `frames` (frames of a sender the vehicle takes), `refused`, `releases` (frames that released at
// least one channel and set none), `lastFrameAt`.
import { RcChannelsOverride, type Received } from '@flight-deck/mavlink'

/** How many channels the vehicle reads of the message. */
const READ_CHANNELS = 16

/** What a channel's value in a frame does: leave the channel, release it, or set it. */
type Effect = 'leave' | 'release' | 'set'

/**
 * What value `v` does to channel `i` (0 based).
 *
 * @param i the channel
 * @param v the value in the frame
 * @returns the effect
 */
function effectOf(i: number, v: number): Effect {
  const [leave, release] = i < 8 ? [[65535], 0] : [[0, 65535], 65534]
  if (leave.includes(v)) {
    return 'leave'
  }

  return v === release ? 'release' : 'set'
}

/**
 * The channels 1 to 16 of a frame.
 *
 * @param m the frame
 * @returns their values
 */
function rawOf(m: RcChannelsOverride): number[] {
  return [
    m.chan1Raw,
    m.chan2Raw,
    m.chan3Raw,
    m.chan4Raw,
    m.chan5Raw,
    m.chan6Raw,
    m.chan7Raw,
    m.chan8Raw,
    m.chan9Raw,
    m.chan10Raw,
    m.chan11Raw,
    m.chan12Raw,
    m.chan13Raw,
    m.chan14Raw,
    m.chan15Raw,
    m.chan16Raw,
  ]
}

/** The override of the simulated autopilot's radio channels. */
export class SimRc {
  /** RC_OVERRIDE_TIME in milliseconds: how long an override lasts. 0: overrides are off. Negative: they never expire. */
  overrideTimeMs = 3000
  /** MAV_GCS_SYSID: the lowest sender taken. */
  gcsLow = 255
  /** MAV_GCS_SYSID_HI: the highest sender taken (a high of 0, or one below `gcsLow`, is none: `gcsLow` alone). */
  gcsHigh = 0
  /** How many frames of a sender the vehicle takes came. */
  frames = 0
  /** How many frames of another sender came. */
  refused = 0
  /** How many frames of a sender it takes only released channels. */
  releases = 0
  /** When the last frame that was taken came (ms since 1970), 0 for none. */
  lastFrameAt = 0
  private readonly values: number[] = new Array<number>(READ_CHANNELS).fill(0)
  private readonly at: number[] = new Array<number>(READ_CHANNELS).fill(0)

  /**
   * The override of a vehicle's channels.
   *
   * @param forMe whether a target is the vehicle
   * @param base the pulses of the radio's own channels
   */
  constructor(
    readonly forMe: (system: number, component: number) => boolean,
    readonly base: () => number[],
  ) {}

  /**
   * Whether a sender with this system id is one the vehicle takes overrides from.
   *
   * @param sysid the sender's system id
   * @returns true when it takes them
   */
  takes(sysid: number): boolean {
    return sysid >= this.gcsLow && sysid <= Math.max(this.gcsHigh, this.gcsLow)
  }

  /**
   * Handles the message when it is RC_CHANNELS_OVERRIDE; true when it was.
   *
   * @param r the message
   * @returns whether it was RC_CHANNELS_OVERRIDE
   */
  handle(r: Received): boolean {
    const m = r.message
    if (!(m instanceof RcChannelsOverride)) {
      return false
    }
    if (!this.forMe(m.targetSystem, m.targetComponent)) {
      return true
    }
    this.from(r.packet.header.sysid, m)

    return true
  }

  /**
   * Takes a frame for the vehicle from `sysid`: refused from a sender it doesn't know, ignored with overrides off.
   *
   * @param sysid the sender's system id
   * @param m the frame
   */
  private from(sysid: number, m: RcChannelsOverride): void {
    if (!this.takes(sysid)) {
      this.refused += 1
    } else if (this.overrideTimeMs !== 0) {
      this.take(m)
    }
  }

  /**
   * Takes a frame of a sender it takes overrides from.
   *
   * @param m the frame
   */
  private take(m: RcChannelsOverride): void {
    const now = Date.now()
    const counts = { set: 0, release: 0, leave: 0 }
    rawOf(m).forEach((v, i) => {
      const effect = effectOf(i, v)
      counts[effect] += 1

      if (effect !== 'leave') {
        this.values[i] = effect === 'set' ? v : 0
        this.at[i] = effect === 'set' ? now : this.at[i]!
      }
    })
    this.frames += 1
    this.lastFrameAt = now

    if (counts.set === 0 && counts.release > 0) {
      this.releases += 1
    }
  }

  /**
   * Whether channel `i` (0 based) has an override that has not run out.
   *
   * @param i the channel
   * @returns true while it has one
   */
  overridden(i: number): boolean {
    const v = this.values[i] ?? 0
    if (v === 0) {
      return false
    }

    return this.overrideTimeMs < 0 || Date.now() - this.at[i]! < this.overrideTimeMs
  }

  /**
   * The pulse of each channel of the radio as RC_CHANNELS says it: an override while it lasts, else the radio's own.
   *
   * @returns the pulses
   */
  pulses(): number[] {
    return this.base().map((own, i) => (this.overridden(i) ? this.values[i]! : own))
  }
}
