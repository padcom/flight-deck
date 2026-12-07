// Writing a firmware to a flight controller on USB (Mission Planner's Install Firmware). The firmware comes first, whole, so
// that nothing is touched for one that cannot be had. A connected vehicle is then sent to its bootloader and the link dropped;
// without a link the board is waited for (a board just plugged in is in its bootloader for a few seconds). Nothing is erased
// unless the bootloader says it is the board the firmware is for, with room for it; what was written is checked by its CRC.
// A board whose writing failed stays in its bootloader, and takes another try.
import { inflateSync } from 'node:zlib'
import type {
  ControlOutcome, FirmwareBoard, FirmwareCatalog, FirmwareChoice, FirmwareRelease, FirmwareState, FirmwareVehicle, LinkState,
  SerialPortInfo, VehicleMessage, VehicleState,
} from '@flight-deck/contract'
import {
  type Apj, ApjError, type BootBoard, BootError, type FirmwareBuild, OLDEST_REVISION, readApj, releasesOf,
} from '@flight-deck/firmware'
import { MavCmd, type MavLinkConnection } from '@flight-deck/mavlink'
import { CommandCall, type Target } from '@flight-deck/vehicle'
import { BoardSearch, type FirmwarePorts, type FirmwareWaits, type FoundBoard, isAdapter } from './firmwareBoard'
import type { FirmwareSource } from './firmwareSource'
import { DONE, answerOf, outcomeOfResult, refusal } from './outcomes'

/** What the flasher needs of the link. */
export interface FirmwareLink {
  /** The link as it is. */
  state(): LinkState
  /** What is known of the vehicle. */
  vehicle(): VehicleState
  /** The vehicle's messages. */
  messages(): VehicleMessage[]
  /** The connection to the vehicle and its address, null without one. */
  connection(): { conn: MavLinkConnection, target: Target } | null
  /** The vehicle's parameters, which know its board. */
  params(): { boardId(): Promise<number | null> } | null
  /** Drops the link. */
  disconnect(): Promise<LinkState>
}

/** What the flasher works with. */
export interface FirmwareParts extends FirmwarePorts {
  /** The link. */
  link: FirmwareLink
  /** Where the firmware comes from. */
  source: Pick<FirmwareSource, 'builds' | 'file'>
  /** Hears where the writing is. */
  tell: (state: FirmwareState) => void
  /** How long it waits (tests make it short). */
  wait?: FirmwareWaits | undefined
}

/** No writing. */
const IDLE: FirmwareState = { phase: 'idle', progress: 0, erased: false }

/** The phases in which a writing runs. */
const RUNNING = new Set<FirmwareState['phase']>(['download', 'reboot', 'wait', 'erase', 'write', 'verify'])

/** The phases in which it can still be stopped. */
const STOPPABLE = new Set<FirmwareState['phase']>(['download', 'reboot', 'wait'])

/** A writing that cannot go on, as a message key of the UI. */
class Failure extends Error {
  /**
   * A failure.
   *
   * @param key the message
   * @param params its parameters
   */
  constructor(readonly key: string, readonly params: Record<string, string | number> = {}) {
    super(key)
  }
}

/**
 * Whether an error names a fault of the firmware file or the bootloader.
 *
 * @param error the error
 * @returns true when it does
 */
function faulty(error: unknown): error is ApjError | BootError {
  return error instanceof ApjError || error instanceof BootError
}

/**
 * Why a writing failed.
 *
 * @param error what was thrown
 * @returns the message and its parameters
 */
function reasonOf(error: unknown): Pick<FirmwareState, 'reasonKey' | 'reasonParams'> {
  if (error instanceof Failure) {
    return { reasonKey: error.key, reasonParams: error.params }
  }
  if (faulty(error)) {
    return { reasonKey: `firmware.reason.${error.fault}` }
  }

  return { reasonKey: 'firmware.reason.other', reasonParams: { why: String(error) } }
}

/**
 * Throws a refusal.
 *
 * @param outcome the refusal, or null for none
 */
function failOn(outcome: ControlOutcome | null): void {
  if (outcome?.ok === false) {
    throw new Failure(outcome.reasonKey, outcome.reasonParams)
  }
}

/**
 * The image of a firmware file.
 *
 * @param packed the image as the file has it
 * @returns the bytes
 */
function unpack(packed: string): Uint8Array {
  return inflateSync(Buffer.from(packed, 'base64'), { maxOutputLength: 33_554_432 })
}

/**
 * The USB id of a port.
 *
 * @param port the port
 * @returns the id (`1209:5741`)
 */
function usbOf(port: SerialPortInfo): string {
  return `${port.vendorId ?? ''}:${port.productId ?? ''}`.toLowerCase()
}

/**
 * The boards there are builds for.
 *
 * @param builds the builds
 * @returns the boards, by name
 */
function boardsOf(builds: readonly FirmwareBuild[]): FirmwareBoard[] {
  const vehicles = new Map<string, Set<FirmwareVehicle>>()

  for (const { platform, vehicle } of builds) {
    const known = vehicles.get(platform) ?? new Set()
    vehicles.set(platform, known.add(vehicle))
  }

  return [...vehicles].map(([platform, kinds]) => ({ platform, vehicles: [...kinds] }))
    .sort((a, b) => a.platform.localeCompare(b.platform, 'en'))
}

/**
 * Why a firmware cannot be written to a board.
 *
 * @param apj the firmware
 * @param board the board
 * @returns the failure, or null when it can
 */
function unfit(apj: Apj, board: BootBoard): Failure | null {
  if (board.boardId !== apj.boardId) {
    return new Failure('firmware.reason.wrongBoard', { firmware: apj.boardId, board: board.boardId })
  }
  if (board.revision < OLDEST_REVISION) {
    return new Failure('firmware.reason.oldBootloader')
  }

  return apj.image.length > board.flashSize ? new Failure('firmware.reason.tooBig') : null
}

/** Writes firmware. */
export class Firmware {
  private current = IDLE
  private abort = new AbortController()

  /**
   * A flasher.
   *
   * @param parts what it works with
   */
  constructor(private readonly parts: FirmwareParts) {}

  /**
   * Where the writing is.
   *
   * @returns its state
   */
  state(): FirmwareState {
    return this.current
  }

  /**
   * Whether a writing runs: no link can be made then.
   *
   * @returns true when one does
   */
  busy(): boolean {
    return RUNNING.has(this.current.phase)
  }

  /**
   * What there is firmware for.
   *
   * @returns it, or why that is not known
   */
  async catalog(): Promise<FirmwareCatalog> {
    try {
      const builds = await this.parts.source.builds()

      const likely = await this.likely(builds)

      return { ok: true, boards: boardsOf(builds), likely, sure: this.sure(likely) }
    } catch (error) {
      return { ok: false, reasonKey: 'firmware.reason.server', reasonParams: { why: (error as Error).message } }
    }
  }

  /**
   * The versions for a board and a kind of vehicle.
   *
   * @param platform the board
   * @param vehicle the kind of vehicle
   * @returns the versions, as they are offered
   */
  async releases(platform: string, vehicle: FirmwareVehicle): Promise<FirmwareRelease[]> {
    const builds = releasesOf(await this.parts.source.builds(), platform, vehicle)

    return builds.map(({ channel, version, official, url }) => ({ channel, version, official, url }))
  }

  /**
   * Starts writing a firmware.
   *
   * @param firmware the firmware
   * @param port the port the board is expected at, or null for any that appears
   * @returns whether it started
   */
  async flash(firmware: FirmwareChoice, port: string | null): Promise<ControlOutcome> {
    const refused = await this.refused(port)
    if (refused !== null) {
      return refused
    }
    this.abort = new AbortController()
    this.change({ ...IDLE, phase: 'download' })
    void this.run(firmware, port)

    return DONE
  }

  /**
   * Stops the writing, when nothing was erased yet.
   *
   * @returns whether it stopped
   */
  cancel(): ControlOutcome {
    if (!STOPPABLE.has(this.current.phase)) {
      return refusal(this.busy() ? 'firmware.reason.tooLate' : 'firmware.reason.notRunning')
    }
    this.abort.abort()
    this.change(IDLE)

    return DONE
  }

  /**
   * The boards that fit the one that is connected (by its id) or plugged in (by its USB id, which many boards share).
   *
   * @param builds the builds
   * @returns their names
   */
  private async likely(builds: readonly FirmwareBuild[]): Promise<string[]> {
    const id = await this.vehicleBoard()
    const usb = id === null ? new Set((await this.parts.ports()).map(usbOf)) : new Set<string>()
    // Devices of a CAN bus have the USB id of every other board.
    const own = (b: FirmwareBuild): boolean => b.vehicle !== 'AP_Periph' && b.usb.some(u => usb.has(u))
    const fits = builds.filter(b => b.boardId === id || own(b))

    return boardsOf(fits).map(b => b.platform)
  }

  /**
   * The board it is for certain: the only one that fits, or the one the vehicle's banner names ("CubeOrange 003A0024 …").
   *
   * @param likely the boards that fit
   * @returns its name, or null
   */
  private sure(likely: readonly string[]): string | null {
    const named = new Set(this.parts.link.messages().map(m => m.text.split(' ')[0]))
    const sure = likely.length === 1 ? likely : likely.filter(name => named.has(name))

    return sure[0] ?? null
  }

  /**
   * Why no writing can start.
   *
   * @param port the port asked for
   * @returns the refusal, or null when one can
   */
  private async refused(port: string | null): Promise<ControlOutcome | null> {
    const ports = await this.parts.ports()
    if (this.busy()) {
      return refusal('firmware.reason.busy')
    }
    const reasons = [this.otherLink(), this.armed(), this.adapter(ports, port)]

    return reasons.find(reason => reason !== null) ?? null
  }

  /**
   * A refusal for a port that is a USB serial adapter's: a radio, over which no firmware is written.
   *
   * @param ports the computer's ports
   * @param port the port asked for
   * @returns the refusal, or null
   */
  private adapter(ports: readonly SerialPortInfo[], port: string | null): ControlOutcome | null {
    const at = this.linkPath() ?? port

    return isAdapter(ports.find(p => p.path === at)) ? refusal('firmware.reason.adapter') : null
  }

  /**
   * A refusal while there's a link that is not on USB (a simulator, a network).
   *
   * @returns the refusal, or null
   */
  private otherLink(): ControlOutcome | null {
    const { kind } = this.parts.link.state()
    const none = kind === 'disconnected' || kind === 'failed'

    return none || this.linkPath() !== null ? null : refusal('firmware.reason.notUsb')
  }

  /**
   * A refusal while the vehicle is armed.
   *
   * @returns the refusal, or null
   */
  private armed(): ControlOutcome | null {
    return this.parts.link.vehicle().heartbeat?.armed === true ? refusal('firmware.reason.armed') : null
  }

  /**
   * The port of the link.
   *
   * @returns the port; null without a link that is up, or for one that is not serial
   */
  private linkPath(): string | null {
    const state = this.parts.link.state()
    const up = state.kind === 'connected' || state.kind === 'lost'

    return up && state.target.kind === 'serial' ? state.target.path : null
  }

  /**
   * Writes a firmware, from its download to the end.
   *
   * @param firmware the firmware
   * @param port the port asked for
   */
  private async run(firmware: FirmwareChoice, port: string | null): Promise<void> {
    const { signal } = this.abort

    try {
      const apj = await this.fetched(firmware)
      signal.throwIfAborted()
      await this.write(apj, await this.prepared(apj, port, signal), signal)
      this.change({ ...IDLE, phase: 'done', progress: 1 })
    } catch (error) {
      if (!signal.aborted) {
        this.change({ ...this.current, phase: 'failed', ...reasonOf(error) })
      }
    }
  }

  /**
   * The firmware, whole.
   *
   * @param firmware which
   * @returns it
   */
  private async fetched(firmware: FirmwareChoice): Promise<Apj> {
    return readApj('url' in firmware ? await this.parts.source.file(firmware.url) : firmware.file, unpack)
  }

  /**
   * Sends a connected vehicle to its bootloader and drops the link; nothing without one.
   *
   * @param apj the firmware
   * @param port the port asked for
   * @param signal stops it
   * @returns the port the board is expected at, or null for any that appears
   */
  private async prepared(apj: Apj, port: string | null, signal: AbortSignal): Promise<string | null> {
    const path = this.linkPath()
    if (path === null) {
      return port
    }
    await this.fitsVehicle(apj)
    signal.throwIfAborted()
    this.change({ ...IDLE, phase: 'reboot' })
    await this.toBootloader()
    await this.parts.link.disconnect()

    return path
  }

  /**
   * Checks that the firmware is for the connected vehicle's board, when the vehicle says which it is.
   *
   * @param apj the firmware
   */
  private async fitsVehicle(apj: Apj): Promise<void> {
    const board = await this.vehicleBoard()
    if (board !== null && board !== apj.boardId) {
      throw new Failure('firmware.reason.wrongBoard', { firmware: apj.boardId, board })
    }
  }

  /**
   * The connected vehicle's board.
   *
   * @returns its id, or null
   */
  private async vehicleBoard(): Promise<number | null> {
    return await this.parts.link.params()?.boardId() ?? null
  }

  /** Sends the vehicle to its bootloader; one that does not answer may be there already. */
  private async toBootloader(): Promise<void> {
    failOn(this.armed())
    const c = this.parts.link.connection()
    if (c === null) {
      throw new Failure('vehicle.notConnected')
    }
    const call = new CommandCall(c.conn, c.target, { timeoutMs: 1000, retries: 0 })
    const result = await answerOf(() => call.run(MavCmd.PREFLIGHT_REBOOT_SHUTDOWN, [3]))
    failOn(result === null ? null : outcomeOfResult(result))
  }

  /**
   * Waits for the board and writes the firmware to it.
   *
   * @param apj the firmware
   * @param path the port the board is expected at, or null for any that appears
   * @param signal stops the wait
   */
  private async write(apj: Apj, path: string | null, signal: AbortSignal): Promise<void> {
    signal.throwIfAborted()
    this.change({ ...IDLE, phase: 'wait' })
    const found = await new BoardSearch(this.parts, path, this.parts.wait).run(signal)
    if (found === null) {
      throw new Failure('firmware.reason.noBoard')
    }

    try {
      signal.throwIfAborted()
      await this.checked(apj, found)
      await this.written(apj, found)
      // The bootloader completes the firmware as it starts it: one that failed is never started.
      await found.boot.reboot()
    } finally {
      found.boot.close()
    }
  }

  /**
   * Checks that the firmware is for the board; a board it is not for goes back to the firmware it has.
   *
   * @param apj the firmware
   * @param found the board
   * @param found.boot its bootloader
   * @param found.board what it says it is
   */
  private async checked(apj: Apj, { boot, board }: FoundBoard): Promise<void> {
    const failure = unfit(apj, board)
    if (failure !== null) {
      await boot.reboot()
      throw failure
    }
  }

  /**
   * Erases the board, writes the firmware and checks it.
   *
   * @param apj the firmware
   * @param found the board
   * @param found.boot its bootloader
   * @param found.board what it says it is
   */
  private async written(apj: Apj, { boot, board }: FoundBoard): Promise<void> {
    const { image } = apj
    this.change({ phase: 'erase', progress: 0, erased: true })
    await boot.erase()
    let told = 0
    await boot.program(image, done => {
      // A hundred events are enough.
      if (Math.floor(100 * done / image.length) > told) {
        told = Math.floor(100 * done / image.length)
        this.change({ phase: 'write', progress: done / image.length, erased: true })
      }
    })
    this.change({ phase: 'verify', progress: 1, erased: true })
    await boot.verify(image, board.flashSize)
  }

  /**
   * Changes where the writing is, and says so.
   *
   * @param state where it is
   */
  private change(state: FirmwareState): void {
    this.current = state
    this.parts.tell(state)
  }
}
