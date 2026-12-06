// A board in its bootloader, for tests: the far end of a stream. It answers as the real one does and keeps what is written.
import { type ByteStream, chunks } from '@flight-deck/mavlink'
import { type BootBoard, Boot, Info, bootCrc } from './bootloader'

/** A simulated bootloader. */
export class SimBootloader {
  /** The flash. */
  readonly flash: Uint8Array
  /** The commands taken, in order (each command's first byte). */
  readonly commands: number[] = []
  /** Whether it was told to start the firmware. */
  rebooted = false
  /** Breaks the byte at this address as it is written (none: null). */
  breakAt: number | null = null
  /** The commands it refuses. */
  readonly refuses = new Set<number>()
  private at = 0

  /**
   * A bootloader on a stream.
   *
   * @param stream the stream
   * @param board what it says it is
   */
  constructor(private readonly stream: ByteStream, readonly board: BootBoard) {
    this.flash = new Uint8Array(board.flashSize)
    void this.run()
  }

  /** Answers commands until the stream ends. */
  private async run(): Promise<void> {
    for await (const chunk of chunks(this.stream)) {
      // The uploader waits for each answer, so a chunk is one command.
      await this.stream.write(Uint8Array.from(this.take(chunk)))
    }
  }

  /**
   * Takes a command.
   *
   * @param bytes the command
   * @returns the answer
   */
  private take(bytes: Uint8Array): number[] {
    const command = bytes[0]!
    this.commands.push(command)

    if (this.refuses.has(command)) {
      return [Boot.INSYNC, Boot.FAILED]
    }

    return bytes.at(-1) === Boot.EOC ? [...this.does(command, bytes), Boot.INSYNC, Boot.OK] : [Boot.INSYNC, Boot.INVALID]
  }

  /**
   * Does what a command says.
   *
   * @param command the command
   * @param bytes all of it
   * @returns what comes before the sync
   */
  private does(command: number, bytes: Uint8Array): number[] {
    const doings: Record<number, () => number[]> = {
      [Boot.GET_DEVICE]: () => this.word(this.says(bytes[1]!)),
      [Boot.CHIP_ERASE]: () => this.erase(),
      [Boot.PROG_MULTI]: () => this.program(bytes.subarray(2, -1)),
      [Boot.GET_CRC]: () => this.word(bootCrc(this.flash)),
      [Boot.REBOOT]: () => this.reboot(),
    }

    return doings[command]?.() ?? []
  }

  /**
   * What the board says of itself.
   *
   * @param what which (`Info`)
   * @returns the value
   */
  private says(what: number): number {
    const { revision, boardId, boardRevision, flashSize } = this.board

    return {
      [Info.REVISION]: revision, [Info.BOARD]: boardId, [Info.BOARD_REVISION]: boardRevision, [Info.FLASH_SIZE]: flashSize,
    }[what] ?? 0
  }

  /**
   * A word as it is sent.
   *
   * @param value the value
   * @returns its bytes
   */
  private word(value: number): number[] {
    return [0, 8, 16, 24].map(shift => value >>> shift & 0xFF)
  }

  /**
   * Erases the flash.
   *
   * @returns nothing to say
   */
  private erase(): number[] {
    this.flash.fill(0xFF)
    this.at = 0

    return []
  }

  /**
   * Writes after what was written.
   *
   * @param part the bytes
   * @returns nothing to say
   */
  private program(part: Uint8Array): number[] {
    this.flash.set(part, this.at)

    if (this.breakAt !== null) {
      this.flash[this.breakAt] = 0x55
    }
    this.at += part.length

    return []
  }

  /**
   * Starts the firmware.
   *
   * @returns nothing to say
   */
  private reboot(): number[] {
    this.rebooted = true

    return []
  }
}
