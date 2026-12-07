// A new firmware for the SiK radio on a serial port: ArduPilot's for that radio, or one of a file. Nothing is erased before the
// radio said which it is and the firmware is here in full.
import type { ControlOutcome, SikUpdate, SikUpdateState, VehicleState } from '@flight-deck/contract'
import { type ByteStream, delay } from '@flight-deck/mavlink'
import { type HexBlock, readHex } from '@flight-deck/dfu'
import { DONE, refusal } from './outcomes'
import type { PortChoice, ToolPorts } from './ports'
import { BOOT_WAITS, type BootWaits, type SikBoard, SikBoot } from './sikBoot'
import { SIK_WAITS, SikTalk, type SikWaits } from './sikTalk'

/** The bootloader's speed. */
const BAUD = 115_200

/** The radios ArduPilot has a firmware for, by their kind. */
const FIRMWARE: Readonly<Record<number, string>> = { 0x42: 'rfd900', 0x43: 'rfd900a', 0x4E: 'hm_trp' }

/** The radios a firmware of a file is written to as well: the RFD900u and RFD900p. */
const OTHERS = new Set([0x4D, 0x81, 0x82])

/** How long a download may take (ms). */
const TIMEOUT_MS = 25_000

/** What it needs of the app. */
export interface SikUpdateParts {
  /** Opens the radio's port. */
  ports: Pick<ToolPorts, 'open'>
  /** What is known of the vehicle. */
  vehicle: () => VehicleState
  /** Hears how it goes. */
  tell: (state: SikUpdateState) => void
  /** Asks the server. */
  fetch?: typeof fetch
  /** How long the radio is waited for. */
  waits?: { talk: SikWaits, boot: BootWaits }
}

/**
 * Why a radio is given no firmware.
 *
 * @param board the radio
 * @param image the firmware of a file, if any
 * @returns the refusal, or null when it is given one
 */
function objection(board: SikBoard, image: Uint8Array | undefined): ControlOutcome | null {
  const known = FIRMWARE[board.id] !== undefined || (image !== undefined && OTHERS.has(board.id))

  return known ? null : refusal('sik.reason.board', { id: board.id.toString(16) })
}

/**
 * Gives a radio's firmware.
 *
 * @param parts what it needs of the app
 * @param board the radio
 * @param image the firmware of a file, if any
 * @returns the firmware; throws when it cannot be had
 */
async function firmwareOf(parts: SikUpdateParts, board: SikBoard, image: Uint8Array | undefined): Promise<HexBlock[]> {
  if (image !== undefined) {
    return readHex(new TextDecoder('latin1').decode(image))
  }
  const { fetch: ask = globalThis.fetch } = parts
  const url = `https://firmware.ardupilot.org/SiK/stable/radio~${FIRMWARE[board.id]}.ihx`
  const res = await ask(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) {
    throw new Error(`the server answered ${res.status}`)
  }

  return readHex(await res.text())
}

/** The update of a radio. */
export class SikUpdater {
  private busy = false
  private readonly waits: { talk: SikWaits, boot: BootWaits }

  /**
   * The update.
   *
   * @param parts what it needs of the app
   */
  constructor(private readonly parts: SikUpdateParts) {
    this.waits = { talk: SIK_WAITS, boot: BOOT_WAITS, ...parts.waits }
  }

  /**
   * Opens the port for something, and closes it.
   *
   * @param port the port
   * @param work what is done
   * @returns what it gave, or why the port could not be opened
   */
  private async during<T>(port: PortChoice, work: (stream: ByteStream) => Promise<T>): Promise<T | ControlOutcome> {
    const opened = await this.parts.ports.open(port)
    if (!opened.ok) {
      return opened
    }
    try {
      return await work(opened.stream)
    } catch (error) {
      return refusal('sik.reason.update', { why: String(error) })
    } finally {
      opened.release()
    }
  }

  /**
   * Has the radio start its bootloader.
   *
   * @param port the radio's port
   * @returns how it went
   */
  private restart(port: PortChoice): Promise<ControlOutcome> {
    return this.during<ControlOutcome>(port, async stream => {
      const talk = new SikTalk(stream, this.waits.talk)
      if (await talk.enter() === null) {
        return refusal('sik.reason.noRadio')
      }
      await talk.tell('AT&UPDATE')

      return DONE
    })
  }

  /**
   * Gives the radio a firmware by its bootloader.
   *
   * @param update the port, and the firmware of a file, if any
   * @returns how it went; null when no bootloader answered
   */
  private load(update: SikUpdate): Promise<ControlOutcome | null> {
    return this.during<ControlOutcome | null>({ path: update.path, baud: BAUD }, async stream => {
      const boot = new SikBoot(stream, this.waits.boot)
      const board = await boot.board()
      const why = board === null ? null : objection(board, update.image)
      if (board === null || why !== null) {
        return why
      }
      await boot.write(await firmwareOf(this.parts, board, update.image), board.id >= 0x80, done => {
        this.parts.tell({ phase: 'writing', done })
      })

      return DONE
    })
  }

  /**
   * Begins giving the radio a firmware.
   *
   * @param update the port, and the firmware of a file, if any
   * @returns whether it begins
   */
  start(update: SikUpdate): ControlOutcome {
    const why = [
      { when: this.busy, key: 'sik.reason.busy' },
      { when: this.parts.vehicle().heartbeat?.armed === true, key: 'sik.reason.armed' },
    ].find(({ when }) => when)
    if (why !== undefined) {
      return refusal(why.key)
    }
    void this.follow(update)

    return DONE
  }

  /**
   * Gives the radio a firmware, and tells how it goes.
   *
   * @param update the port, and the firmware of a file, if any
   */
  private async follow(update: SikUpdate): Promise<void> {
    this.busy = true
    this.parts.tell({ phase: 'writing', done: 0 })
    const outcome = await this.update(update)
    this.busy = false
    const { ok, ...why } = outcome
    this.parts.tell(ok ? { phase: 'done', done: 1 } : { phase: 'failed', done: 0, ...why })
  }

  /**
   * Gives the radio a firmware. One whose last update failed waits in its bootloader already.
   *
   * @param update the port, and the firmware of a file, if any
   * @returns how it went
   */
  async update(update: SikUpdate): Promise<ControlOutcome> {
    const first = await this.load(update)
    if (first !== null) {
      return first
    }
    const restarted = await this.restart(update)
    if (!restarted.ok) {
      return restarted
    }
    await delay(this.waits.talk.guard)

    return await this.load(update) ?? refusal('sik.reason.noBootloader')
  }
}
