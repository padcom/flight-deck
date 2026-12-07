// Replacing the firmware of a DroneCAN node: it is told to, restarts into its bootloader, and reads the file from this ground
// station, 256 bytes at a time, as it likes (a piece that got lost is asked for again). The bootloader checks the whole: it runs
// the new firmware, or stays where it is and can be given another.
import type { ControlOutcome } from '@flight-deck/contract'
import { delay } from '@flight-deck/mavlink'
import { type Frame, OWN_NODE, SERVICES, type Transfer, answerFrames } from './dronecan'
import { DONE, refusal } from './outcomes'

/** The bytes of a piece: one with fewer is the last. */
const PIECE = 256

/** The file's name: whatever a node reads is the one file there is, and a short name keeps its requests short. */
const NAME = 'f'.codePointAt(0)!

/** How many frames go at once: the vehicle holds 20 for its bus. */
const BURST = 10

/** The modes a node says: it works; it waits in its bootloader. */
const WORKS = 0
const MAINTENANCE = 2

/** The answers to being told to replace the firmware that mean it will: it does, or does already. */
const TAKEN = [0, 2]

/** How long it waits (ms): between two looks, between two bursts, and for the node to read on; and how often the node is told. */
export interface UpdateWaits { /**
                                *
                                */
  look: number /**
                *
                */
  burst: number /**
                 *
                 */
  idle: number /**
                *
                */
  tries: number
}

/** The waits. */
export const UPDATE_WAITS: UpdateWaits = { look: 500, burst: 3, idle: 30_000, tries: 20 }

/** What it needs. */
export interface UpdateParts {
  /** The node. */
  node: number
  /** The firmware. */
  data: Uint8Array
  /** Asks the node once. */
  ask(payload: Uint8Array): Promise<Uint8Array | null>
  /** Sends frames on the bus. */
  send(frames: Frame[]): Promise<void>
  /** Whether the bus is still followed. */
  alive(): boolean
  /** Hears how much is there (0 to 1). */
  tell(done: number): void
  /** How long it waits. */
  waits: UpdateWaits
}

/**
 * Where a request to read begins.
 *
 * @param payload the request: 40 bits of where, and the file's name
 * @returns where
 */
function offsetOf(payload: Uint8Array): number {
  return [4, 3, 2, 1, 0].reduce((sum, i) => sum * 256 + (payload[i] ?? 0), 0)
}

/**
 * Whether a transfer asks for a piece of the firmware.
 *
 * @param transfer the transfer
 * @returns true when it does
 */
function isRead(transfer: Transfer): boolean {
  return transfer.kind === 'request' && transfer.service === SERVICES.read.id
}

/**
 * Whether a node refused.
 *
 * @param said what it answered (undefined: nothing)
 * @returns true when it did
 */
function refused(said: ReadonlySet<number | undefined>): boolean {
  return [...said].some(one => one !== undefined && !TAKEN.includes(one))
}

/**
 * Why a node reads nothing.
 *
 * @param said what it answered (undefined: nothing)
 * @returns the message
 */
function whyNot(said: ReadonlySet<number | undefined>): string {
  if (refused(said)) {
    return 'can.reason.notTaken'
  }

  return TAKEN.some(one => said.has(one)) ? 'can.reason.stalled' : 'can.reason.silent'
}

/** The replacing of a node's firmware. */
export class CanUpdate {
  private mode: number | null = null
  private readAt = 0
  private ended = false
  private sending = Promise.resolve()

  /**
   * The replacing.
   *
   * @param parts what it needs
   */
  constructor(private readonly parts: UpdateParts) {}

  /**
   * Hears a transfer.
   *
   * @param transfer the transfer
   */
  hear(transfer: Transfer): void {
    if (transfer.source !== this.parts.node) {
      return
    }
    if (transfer.kind === 'status') {
      this.mode = (transfer.payload[4]! >> 3) & 7
    }
    if (isRead(transfer)) {
      this.read(transfer)
    }
  }

  /**
   * Replaces it.
   *
   * @returns how it went
   */
  async run(): Promise<ControlOutcome> {
    const why = await this.begin() ?? await this.follow()

    return why === null ? DONE : refusal(why)
  }

  /**
   * Gives the node the piece it asks for.
   *
   * @param request what it asks
   */
  private read(request: Transfer): void {
    const at = offsetOf(request.payload)
    const piece = this.parts.data.subarray(at, at + PIECE)
    // What it said of itself before it read is of no use.
    this.mode = this.readAt === 0 ? null : this.mode
    this.ended ||= piece.length < PIECE
    this.readAt = Date.now()
    this.sending = this.give(this.sending, answerFrames(request, SERVICES.read, Uint8Array.of(0, 0, ...piece)))
    this.parts.tell(Math.min(1, (at + piece.length) / this.parts.data.length))
  }

  /**
   * Sends a piece after the one before it, no faster than the bus takes it.
   *
   * @param before the piece before
   * @param frames the piece
   */
  private async give(before: Promise<void>, frames: Frame[]): Promise<void> {
    await before

    for (let i = 0; i < frames.length; i += BURST) {
      // eslint-disable-next-line no-await-in-loop -- in their order
      await this.parts.send(frames.slice(i, i + BURST))
      // eslint-disable-next-line no-await-in-loop -- the bus needs the time
      await delay(this.parts.waits.burst)
    }
  }

  /**
   * Tells the node to replace its firmware until it reads the new one.
   *
   * @returns why it doesn't, or null when it does
   */
  private async begin(): Promise<string | null> {
    const said = new Set<number | undefined>()

    for (let left = this.parts.waits.tries; this.waiting(said, left); left--) {
      // eslint-disable-next-line no-await-in-loop -- one after the other
      const answer = await this.parts.ask(Uint8Array.of(OWN_NODE, NAME))
      said.add(answer?.[0])
      // eslint-disable-next-line no-await-in-loop -- it restarts meanwhile
      await delay(this.parts.waits.look)
    }

    return this.readAt === 0 ? whyNot(said) : null
  }

  /**
   * Whether the node is still to be told.
   *
   * @param said what it answered
   * @param left how often it may be
   * @returns true when it is
   */
  private waiting(said: ReadonlySet<number | undefined>, left: number): boolean {
    return left > 0 && this.readAt === 0 && this.parts.alive() && !refused(said)
  }

  /**
   * Waits until the node has it all, and runs it.
   *
   * @returns why it doesn't, or null when it does
   */
  private async follow(): Promise<string | null> {
    while (this.parts.alive()) {
      const end = this.verdict()
      if (end !== undefined) {
        return end
      }
      // eslint-disable-next-line no-await-in-loop -- it goes on meanwhile
      await delay(this.parts.waits.look)
    }

    return 'can.reason.off'
  }

  /**
   * How it ended.
   *
   * @returns null when it went well, why not, or undefined when it goes on
   */
  private verdict(): string | null | undefined {
    if (this.mode === MAINTENANCE) {
      return 'can.reason.rejected'
    }

    return this.ended && this.mode === WORKS ? null : this.stalled()
  }

  /**
   * Whether the node stopped reading.
   *
   * @returns the message when it did
   */
  private stalled(): string | undefined {
    return Date.now() - this.readAt > this.parts.waits.idle ? 'can.reason.stalled' : undefined
  }
}
