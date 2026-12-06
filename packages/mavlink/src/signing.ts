// MAVLink 2 signing (https://mavlink.io/en/guide/message_signing.html): the key, which received packets to trust, and
// the timestamps of what is sent.
//
// A signed packet counts when its signature matches the key, its timestamp is newer than the last one accepted from the
// same system, component and link (replays are rejected) and, for a stream not heard before, not more than a minute
// behind this end's own timestamp. Unsigned packets are accepted, accepted only for listed messages (RADIO_STATUS from a
// radio that can't sign, for example), or rejected.
//
// The key is a `SigningKey`: its string forms are redacted, and nothing in this library puts its bytes in a message, an
// error or a log.
import { readUint } from './bytes'
import { MavLinkError, type MavLinkPacket, MavLinkPacketSignature, MavLinkProtocolV2, SIGNATURE_LENGTH } from './protocol'
import { sha256 } from './sha256'

/** The length of a signing key (bytes). */
export const SIGNING_KEY_LENGTH = 32

/** The message id of SETUP_SIGNING: a frame of it carries a key, and is never recorded. */
export const SETUP_SIGNING_ID = 256

/** RADIO_STATUS: what a telemetry radio that can't sign injects into the link. */
export const RADIO_STATUS_ID = 109

/** ArduPilot's RADIO, the older form of RADIO_STATUS. */
export const RADIO_ID = 166

const REDACTED = 'SigningKey(redacted)'

/**
 * A secret signing key: 32 bytes. Its string forms are `SigningKey(redacted)`, so it can be printed, interpolated or put
 * in an error without the bytes going with it; `reveal()` is the only way to the bytes.
 */
export class SigningKey {
  readonly #bytes: Uint8Array

  /**
   * A key of these 32 bytes (copied). Anything else is an `INVALID_KEY` MavLinkError (that says the length, never the
   * bytes).
   *
   * @param bytes the key
   */
  constructor(bytes: Uint8Array) {
    if (bytes.length !== SIGNING_KEY_LENGTH) {
      throw new MavLinkError('INVALID_KEY', `a signing key is ${SIGNING_KEY_LENGTH} bytes, not ${bytes.length}`)
    }
    this.#bytes = bytes.slice()
  }

  /**
   * A key from a passphrase: its SHA-256, as Mission Planner and MAVProxy make them.
   *
   * @param passphrase the passphrase
   * @returns the key
   */
  static fromPassphrase(passphrase: string): SigningKey {
    return new SigningKey(sha256(passphrase))
  }

  /**
   * A new key from the system's secure random source.
   *
   * @returns the key
   */
  static random(): SigningKey {
    return new SigningKey(crypto.getRandomValues(new Uint8Array(SIGNING_KEY_LENGTH)))
  }

  /**
   * The all-zero key: sent with SETUP_SIGNING it turns signing off.
   *
   * @returns the key
   */
  static none(): SigningKey {
    return new SigningKey(new Uint8Array(SIGNING_KEY_LENGTH))
  }

  /**
   * Whether this is the all-zero key (signing off).
   *
   * @returns whether this is the all-zero key (signing off)
   */
  get isNone(): boolean {
    return this.#bytes.every(b => b === 0)
  }

  /**
   * A copy of the key's bytes. Keep them out of logs and messages.
   *
   * @returns the bytes
   */
  reveal(): Uint8Array {
    return this.#bytes.slice()
  }

  /**
   * Whether `other` is the same key (compared in constant time).
   *
   * @param other the other key
   * @returns true when equal
   */
  equals(other: SigningKey): boolean {
    const theirs = other.reveal()
    let diff = 0
    for (let i = 0; i < SIGNING_KEY_LENGTH; i++) {
      diff |= this.#bytes[i]! ^ theirs[i]!
    }

    return diff === 0
  }

  /**
   * The text form.
   *
   * @returns `SigningKey(redacted)`
   */
  toString(): string {
    return REDACTED
  }

  /**
   * The JSON form.
   *
   * @returns `SigningKey(redacted)`
   */
  toJSON(): string {
    return REDACTED
  }

  /**
   * The text form.
   *
   * @returns `SigningKey(redacted)`, for Node's inspect
   */
  [Symbol.for('nodejs.util.inspect.custom')](): string {
    return REDACTED
  }
}

/** What happens to unsigned packets: all accepted, only these message ids, or none. */
export type UnsignedPolicy = { kind: 'accept' } | { kind: 'acceptListed', ids: number[] } | { kind: 'reject' }

/** The unsigned policies. */
export const UnsignedPolicy = {
  accept: { kind: 'accept' } as UnsignedPolicy,
  reject: { kind: 'reject' } as UnsignedPolicy,
  /**
   * Only these message ids.
   *
   * @param ids the message ids
   * @returns the policy
   */
  acceptListed: (ids: number[]): UnsignedPolicy => ({ kind: 'acceptListed', ids }),
}

/**
 * Why a packet wasn't accepted. A replay: its timestamp isn't newer than the last accepted from the same stream, or
 * (the first of a stream) is more than the window behind this end's timestamp.
 */
export type Rejection = 'Unsigned' | 'BadSignature' | 'Replay'

/** The rejections. */
export const Rejection = { Unsigned: 'Unsigned', BadSignature: 'BadSignature', Replay: 'Replay' } as const

/** The options of a signing policy. */
export interface SigningOptions {
  /** The link id this end signs with (default 1). */
  linkId?: number
  /** How far behind this end's timestamp the first packet of a stream may be, in ms (default 60 000; 0: no check). */
  windowMs?: number
  /** Whether a connection with this policy signs what it sends (default true; MAVLink 2 only). */
  signOutgoing?: boolean
  /** Now, in ms since 1970 (default `Date.now()`; for tests). */
  clock?: () => number
}

/**
 * A time in the signature's units: 10 µs since 2015-01-01.
 *
 * @param ms ms since 1970
 * @returns the timestamp
 */
export function signingTimestamp(ms: number): number {
  return (ms - MavLinkProtocolV2.SIGNATURE_START_TIME) * 100
}

/**
 * Whether `frame` (a whole MAVLink frame) is a SETUP_SIGNING, which carries a key: such frames are never recorded.
 *
 * @param frame the frame
 * @returns true when it carries a key
 */
export function carriesKey(frame: Uint8Array): boolean {
  return frame.length >= MavLinkProtocolV2.PAYLOAD_OFFSET
    && frame[0] === MavLinkProtocolV2.START_BYTE
    && readUint(frame, 7, 3) === SETUP_SIGNING_ID
}

/**
 * Whether an unsigned packet of `msgid` is taken.
 *
 * @param policy the policy
 * @param msgid the message id
 * @returns true when taken
 */
function takesUnsigned(policy: UnsignedPolicy, msgid: number): boolean {
  if (policy.kind === 'acceptListed') {
    return policy.ids.includes(msgid)
  }

  return policy.kind === 'accept'
}

/**
 * A link's signing: the key, which received packets to trust, and the timestamps of what is signed. Give it to a
 * connection (`ConnectionOptions.signing`, or `useSigning` on a running one).
 */
export class SigningPolicy {
  readonly #key: SigningKey
  readonly #secret: Uint8Array
  /** The link id this end signs with. */
  readonly linkId: number
  /** Whether a connection with this policy signs what it sends. */
  readonly signOutgoing: boolean
  private readonly window: number
  private readonly clock: () => number
  /** The last timestamp accepted per system, component and link. */
  private readonly last = new Map<number, number>()
  /** This end's timestamp (10 µs units since 2015): the greatest of its clock, what it signed last, and accepted. */
  timestamp: number
  /** Unsigned packets rejected. */
  rejectedUnsigned = 0
  /** Packets with a wrong signature. */
  rejectedSignature = 0
  /** Replays rejected. */
  rejectedReplay = 0

  /**
   * A policy.
   *
   * @param key the key
   * @param unsigned what happens to unsigned packets
   * @param options the rest
   */
  constructor(key: SigningKey, readonly unsigned: UnsignedPolicy = UnsignedPolicy.reject, options: SigningOptions = {}) {
    const o = { linkId: 1, signOutgoing: true, windowMs: 60_000, clock: (): number => Date.now(), ...options }
    this.#key = key
    this.#secret = key.reveal()
    this.linkId = o.linkId & 0xFF
    this.signOutgoing = o.signOutgoing
    this.window = o.windowMs * 100
    this.clock = o.clock
    this.timestamp = signingTimestamp(this.clock())
  }

  /**
   * The key (redacted when shown).
   *
   * @returns the key (redacted when shown)
   */
  get signingKey(): SigningKey {
    return this.#key
  }

  /**
   * Moves this end's timestamp up to `units` if it's behind (SETUP_SIGNING's initial timestamp, say).
   *
   * @param units 10 µs since 2015
   */
  advanceTo(units: number): void {
    this.timestamp = Math.max(this.timestamp, units)
  }

  /**
   * The timestamp for the next packet signed: this end's clock, and always at least one more than the last.
   *
   * @returns the timestamp
   */
  nextTimestamp(): number {
    const now = signingTimestamp(this.clock())
    this.timestamp = now > this.timestamp ? now : this.timestamp + 1

    return this.timestamp
  }

  /**
   * `frame` (serialized with the IFLAG_SIGNED flag set) signed with this policy's key and link id, at the next timestamp.
   *
   * @param frame the frame
   * @returns the signed frame
   */
  sign(frame: Uint8Array): Uint8Array {
    const signed = new Uint8Array(frame.length + SIGNATURE_LENGTH)
    signed.set(frame)
    const s = new MavLinkPacketSignature(signed)
    s.setLinkId(this.linkId)
    s.setTimestamp(this.nextTimestamp())
    s.setSignature(s.calculate(this.#secret))

    return signed
  }

  /**
   * Whether `p` is to be trusted (the matching counter goes up when it isn't).
   *
   * @param p the packet
   * @returns null when trusted, else why not
   */
  check(p: MavLinkPacket): Rejection | null {
    if (p.signature === null) {
      return this.checkUnsigned(p)
    }
    if (!p.signature.matches(this.#secret)) {
      this.rejectedSignature += 1

      return Rejection.BadSignature
    }

    return this.checkReplay(p, p.signature)
  }

  /**
   * The unsigned policy's verdict.
   *
   * @param p the packet
   * @returns null when taken
   */
  private checkUnsigned(p: MavLinkPacket): Rejection | null {
    if (takesUnsigned(this.unsigned, p.header.msgid)) {
      return null
    }
    this.rejectedUnsigned += 1

    return Rejection.Unsigned
  }

  /**
   * Rejects a replay; takes the packet's timestamp as the stream's latest otherwise.
   *
   * @param p the packet
   * @param sig its signature
   * @returns null when it's no replay
   */
  private checkReplay(p: MavLinkPacket, sig: MavLinkPacketSignature): Rejection | null {
    const stream = (p.header.sysid << 16) | (p.header.compid << 8) | sig.linkId
    const before = this.last.get(stream)
    const ts = sig.timestamp
    const stale = before === undefined ? this.window > 0 && ts + this.window < this.timestamp : ts <= before
    if (stale) {
      this.rejectedReplay += 1

      return Rejection.Replay
    }
    this.last.set(stream, ts)
    this.advanceTo(ts)

    return null
  }

  /**
   * The text form.
   *
   * @returns the policy without its key
   */
  toString(): string {
    return `SigningPolicy(link ${this.linkId}, key redacted)`
  }
}
