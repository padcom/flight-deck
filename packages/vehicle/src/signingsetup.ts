// Sending a signing key to a vehicle (SETUP_SIGNING, https://mavlink.io/en/guide/message_signing.html), and taking it
// away again.
//
// SETUP_SIGNING has no acknowledgement. A key is known to have arrived when a command signed with it is answered by the
// vehicle with a signed COMMAND_ACK (the vehicle signs what it sends once it holds a key); signing is known to be off
// when an unsigned command is answered unsigned. The command is a harmless MAV_CMD_REQUEST_MESSAGE for
// AUTOPILOT_VERSION.
//
// ArduPilot takes SETUP_SIGNING on any link, but on a link other than USB a vehicle that already signs only takes it
// signed with the key it holds: to change or remove a key, the connection must be signing with the current one. The key
// goes to one system and component, never broadcast, and the frame is never recorded (`TlogTap` leaves it out).
import {
  AutopilotVersion, CommandAck, CommandLong, MavCmd, MavLinkError, MavResult, SetupSigning, SigningKey,
  type MavLinkConnection, type Received, type SigningPolicy,
} from '@flight-deck/mavlink'
import { type Target, from } from './operations'

/** The options of a `SigningSetup`. */
export interface SigningSetupOptions {
  /** How long to wait for the confirming answer, per try (ms; default 1000). */
  timeoutMs?: number
  /** How many times to try again when no answer confirms (default 3). */
  retries?: number
  /** Stops the setup (`ABORTED`). */
  signal?: AbortSignal | null
}

/** How a provisioning or a disabling went. */
export interface SigningResult {
  /** Whether the vehicle answered as it does only when it holds the key (provision) or no key (disable). */
  confirmed: boolean
  /** How many times SETUP_SIGNING was sent. */
  attempts: number
  /** The vehicle's MAV_RESULT for the confirming command, when it answered. */
  result: number | null
}

/** What one exchange sends: the key, the policy the connection takes for it, and whether the answer is signed. */
interface Exchange {
  /** The key sent. */
  key: SigningKey
  /** The policy the connection signs and checks with after it (null: none). */
  next: SigningPolicy | null
  /** Whether the confirming answer comes signed. */
  signed: boolean
}

/** Sends a signing key to `target` and confirms it, or turns its signing off. `conn.run()` must be running. */
export class SigningSetup {
  private readonly options: Required<SigningSetupOptions>

  /**
   * A setup.
   *
   * @param conn the connection
   * @param target the vehicle
   * @param options how long to wait, how often to try, and a signal
   */
  constructor(private readonly conn: MavLinkConnection, private readonly target: Target, options: SigningSetupOptions = {}) {
    this.options = { timeoutMs: 1000, retries: 3, signal: null, ...options }
  }

  /**
   * Sends `policy`'s key to the target with SETUP_SIGNING (initial timestamp: now) and confirms it with a signed command
   * answered signed. Once confirmed the connection signs and checks with `policy`; when not, it is left with the signing
   * it had (the vehicle may or may not hold the key: try again, or `disable`). An `INVALID_KEY` MavLinkError for the
   * all-zero key.
   *
   * @param policy the new signing
   * @returns how it went
   */
  async provision(policy: SigningPolicy): Promise<SigningResult> {
    if (policy.signingKey.isNone) {
      throw new MavLinkError('INVALID_KEY', 'the all-zero key turns signing off: use disable()')
    }

    const result = await this.exchange({ key: policy.signingKey, next: policy, signed: true })

    return result
  }

  /**
   * Sends the all-zero key and a zero initial timestamp with SETUP_SIGNING (signed with the connection's current key, if
   * any) and confirms that the target answers an unsigned command unsigned. Once confirmed the connection neither signs
   * nor checks; when not, it keeps the signing it had.
   *
   * @returns how it went
   */
  disable(): Promise<SigningResult> {
    return this.exchange({ key: SigningKey.none(), next: null, signed: false })
  }

  /**
   * Sends SETUP_SIGNING and the confirming command until the vehicle confirms, or the tries run out.
   *
   * @param x what to send
   * @returns how it went
   */
  private async exchange(x: Exchange): Promise<SigningResult> {
    const before = this.conn.signing
    const tries = this.options.retries + 1
    for (let attempt = 1; attempt <= tries; attempt++) {
      // eslint-disable-next-line no-await-in-loop -- one try after the other
      const result = await this.attempt(x, before, attempt)
      if (result !== null) {
        return { confirmed: true, attempts: attempt, result }
      }
    }
    this.conn.useSigning(before)
    this.checkAborted()

    return { confirmed: false, attempts: tries, result: null }
  }

  /**
   * One try.
   *
   * @param x what to send
   * @param before the signing the connection had
   * @param attempt which try (from 1)
   * @returns the MAV_RESULT of the confirming answer, or null when none came
   */
  private async attempt(x: Exchange, before: SigningPolicy | null, attempt: number): Promise<number | null> {
    this.checkAborted()
    // SETUP_SIGNING goes with the signing the link has now (the vehicle may only take it signed).
    this.conn.useSigning(before)
    await this.conn.send(this.setupMessage(x.key, x.next))
    this.conn.useSigning(x.next)
    const accept = (r: Received): boolean => this.isAck(r) && (r.packet.signature !== null) === x.signed
    const reply = this.conn.waitFor(accept, this.options.timeoutMs, this.options.signal)
    await this.conn.send(this.probe(attempt - 1))
    const r = await reply

    return r?.message instanceof CommandAck ? r.message.result : null
  }

  /**
   * The SETUP_SIGNING for a key.
   *
   * @param key the key
   * @param next the policy that goes with it, or null to turn signing off
   * @returns the message
   */
  private setupMessage(key: SigningKey, next: SigningPolicy | null): SetupSigning {
    const m = new SetupSigning()
    m.targetSystem = this.target.system
    m.targetComponent = this.target.component
    // Signing is turned off by the all-zero key WITH a zero timestamp (ArduPilot: a zero key with a timestamp is a key).
    m.initialTimestamp = BigInt(next?.timestamp ?? 0)
    m.secretKey = [...key.reveal()]

    return m
  }

  /**
   * The confirming command: ask for AUTOPILOT_VERSION.
   *
   * @param attempt the confirmation number
   * @returns the command
   */
  private probe(attempt: number): CommandLong {
    const c = new CommandLong()
    c.targetSystem = this.target.system
    c.targetComponent = this.target.component
    c.command = MavCmd.REQUEST_MESSAGE
    c.confirmation = attempt
    c.param1 = AutopilotVersion.MSG_ID

    return c
  }

  /**
   * Whether a message is the target's final COMMAND_ACK of the confirming command.
   *
   * @param r the message
   * @returns true when it is
   */
  private isAck(r: Received): boolean {
    const m = r.message

    return m instanceof CommandAck && from(r, this.target) && m.command === MavCmd.REQUEST_MESSAGE
      && m.result !== MavResult.IN_PROGRESS
  }

  /**
   * The text form.
   *
   * @returns the setup's target
   */
  toString(): string {
    return `SigningSetup(${this.target.system}/${this.target.component})`
  }

  /** Throws an `ABORTED` MavLinkError once the signal has aborted. */
  private checkAborted(): void {
    if (this.options.signal?.aborted) {
      throw new MavLinkError('ABORTED', 'signing setup aborted')
    }
  }
}
