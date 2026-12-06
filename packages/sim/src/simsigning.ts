// MAVLink 2 signing as the simulated autopilot does it (after ArduPilot's documentation, "MAVLink2 Signing", and the
// MAVLink signing spec):
//  - SETUP_SIGNING addressed to it sets the key and moves its signing timestamp up to the message's initial timestamp;
//    the all-zero key with a zero initial timestamp turns signing off (an all-zero key with a timestamp is taken as a
//    key, as ArduPilot does: checked against Copter SITL, where a zero key with a timestamp left signing on). It has no
//    answer. A vehicle that signs takes it (as every other message) only signed with the key it holds.
//  - with a key, everything it sends is signed (link id 0), and a received packet is taken only when its signature
//    matches, its timestamp is newer than the last of its stream and, for a new stream, not more than a minute behind
//    the vehicle's own.
//  - unsigned packets are taken only when they are RADIO_STATUS or RADIO (a telemetry radio can't sign), or on a USB
//    link (`usb`), where ArduPilot takes everything so that a vehicle with an unknown key can still be reached.
// The key is held as a `SigningKey` (redacted when shown). What a test reads: `enabled`, `setups`, and the rejection
// counters.
import {
  RADIO_ID, RADIO_STATUS_ID, SetupSigning, SigningKey, SigningPolicy, UnsignedPolicy,
  type MavLinkConnection, type Received,
} from '@flight-deck/mavlink'

/** The signing of the simulated autopilot. */
export class SimSigning {
  /** The key it holds (null: it neither signs nor checks). */
  private key: SigningKey | null = null
  /** The link is the vehicle's USB port: unsigned packets are taken even while it signs. */
  private usbLink = false
  /** How many SETUP_SIGNING messages it took. */
  setups = 0
  /** Fault: SETUP_SIGNING is ignored (a vehicle without signing). */
  ignoreSetup = false

  /**
   * The signing of a vehicle.
   *
   * @param conn the vehicle's connection
   * @param forMe whether a target is the vehicle
   */
  constructor(
    readonly conn: MavLinkConnection,
    readonly forMe: (system: number, component: number) => boolean,
  ) {}

  /**
   * Whether it holds a key (and so signs and checks).
   *
   * @returns whether it holds a key
   */
  get enabled(): boolean {
    return this.key !== null
  }

  /**
   * Whether the link counts as USB.
   *
   * @returns whether the link counts as USB
   */
  get usb(): boolean {
    return this.usbLink
  }

  /**
   * Makes the link count as USB (unsigned packets taken) or not.
   *
   * @param value whether it is USB
   */
  setUsb(value: boolean): void {
    this.usbLink = value
    this.apply(this.key, 0)
  }

  /**
   * Sets the key as SETUP_SIGNING would (`SigningKey.none()` with a zero timestamp turns signing off).
   *
   * @param k the key
   * @param initialTimestamp the initial signing timestamp (10 µs units since 2015)
   */
  setKey(k: SigningKey, initialTimestamp = 0): void {
    this.apply(k.isNone && initialTimestamp === 0 ? null : k, initialTimestamp)
  }

  /**
   * Unsigned packets it turned away while signing.
   *
   * @returns how many
   */
  get rejectedUnsigned(): number {
    return this.conn.signing?.rejectedUnsigned ?? 0
  }

  /**
   * Signed packets whose signature did not match.
   *
   * @returns how many
   */
  get rejectedSignature(): number {
    return this.conn.signing?.rejectedSignature ?? 0
  }

  /**
   * Signed packets that were replays (or too old).
   *
   * @returns how many
   */
  get rejectedReplay(): number {
    return this.conn.signing?.rejectedReplay ?? 0
  }

  /**
   * Signs and checks with `k` (null: neither), its timestamp at least `initialTimestamp` and what it was.
   *
   * @param k the key
   * @param initialTimestamp the least timestamp
   */
  private apply(k: SigningKey | null, initialTimestamp: number): void {
    this.key = k

    if (k === null) {
      this.conn.useSigning(null)

      return
    }
    const unsigned = this.usbLink ? UnsignedPolicy.accept : UnsignedPolicy.acceptListed([RADIO_STATUS_ID, RADIO_ID])
    const before = this.conn.signing
    const policy = new SigningPolicy(k, unsigned, { linkId: 0 })
    if (before !== null) {
      policy.advanceTo(before.timestamp)
    }
    policy.advanceTo(initialTimestamp)
    this.conn.useSigning(policy)
  }

  /**
   * What it is, without the key.
   *
   * @returns the description
   */
  toString(): string {
    return `SimSigning(${this.key === null ? 'off' : 'on, key redacted'}${this.usbLink ? ', usb' : ''}, ${this.setups} setups)`
  }

  /**
   * Takes SETUP_SIGNING; true when `r` was one (for it or not).
   *
   * @param r the message
   * @returns whether it was SETUP_SIGNING
   */
  handle(r: Received): boolean {
    const m = r.message
    if (!(m instanceof SetupSigning)) {
      return false
    }
    if (!this.ignoreSetup && this.forMe(m.targetSystem, m.targetComponent)) {
      this.take(m)
    }

    return true
  }

  /**
   * Takes the key of a SETUP_SIGNING for it (a key of the wrong length is ignored).
   *
   * @param m the message
   */
  private take(m: SetupSigning): void {
    try {
      this.setKey(new SigningKey(Uint8Array.from(m.secretKey)), Number(m.initialTimestamp))
      this.setups += 1
    } catch {
      // not a key: ignored
    }
  }
}
