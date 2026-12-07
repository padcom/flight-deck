// The bootloader of a SiK telemetry radio: which radio it is, and giving it a firmware, which is read back.
import { type ByteStream, chunks, delay } from '@flight-deck/mavlink'
import type { HexBlock } from '@flight-deck/dfu'

/** What the bootloader is told and says. */
const CODE = {
  OK: 0x10, INSYNC: 0x12, EOC: 0x20, SYNC: 0x21, DEVICE: 0x22, ERASE: 0x23, ADDRESS: 0x24, PROGRAM: 0x27, READ: 0x28,
  REBOOT: 0x30,
} as const

/** The most bytes written, and read, at once. */
const [WRITE, READ] = [32, 255]

/** A radio, as its bootloader says: which it is, and for which frequency. */
export interface SikBoard {
  /** Its kind. */
  id: number
  /** Its frequency's number. */
  frequency: number
}

/** How long the bootloader is waited for (ms): an answer, and the flash to be erased. */
export interface BootWaits { /**
                              *
                              */
  answer: number /**
                  *
                  */
  erase: number
}

/** The waits of a real radio. */
export const BOOT_WAITS: BootWaits = { answer: 2000, erase: 10_000 }

/** How often it looks at what came (ms). */
const LOOK_MS = 2

/**
 * The parts of a block.
 *
 * @param data the block's bytes
 * @param size how many each part has at most
 * @returns the parts
 */
function partsOf(data: Uint8Array, size: number): Uint8Array[] {
  return Array.from({ length: Math.ceil(data.length / size) }, (_, i) => data.subarray(i * size, (i + 1) * size))
}

/** A conversation with a bootloader. */
export class SikBoot {
  private heard: number[] = []

  /**
   * A conversation.
   *
   * @param stream the radio's port
   * @param waits how long it is waited for
   */
  constructor(private readonly stream: ByteStream, private readonly waits: BootWaits = BOOT_WAITS) {
    void this.listen()
  }

  /** Collects what it says. */
  private async listen(): Promise<void> {
    try {
      for await (const bytes of chunks(this.stream)) {
        this.heard.push(...bytes)
      }
    } catch {
      // The port failed: it is silent from here on, which every command says by itself.
    }
  }

  /**
   * Waits for bytes.
   *
   * @param size how many
   * @param wait how long (ms)
   */
  private async until(size: number, wait: number): Promise<void> {
    const end = Date.now() + wait
    while (this.heard.length < size && Date.now() < end) {
      // eslint-disable-next-line no-await-in-loop -- it waits for the answer
      await delay(LOOK_MS)
    }
  }

  /**
   * Says a command, and takes its answer; throws when there is none, or another.
   *
   * @param command the command
   * @param size how many bytes come before its end
   * @param wait how long it may take (ms)
   * @returns those bytes
   */
  private async ask(command: readonly number[], size: number = 0, wait: number = this.waits.answer): Promise<number[]> {
    this.heard = []
    await this.stream.write(Uint8Array.from([...command, CODE.EOC]))
    await this.until(size + 2, wait)

    if (this.heard.slice(size).join() !== [CODE.INSYNC, CODE.OK].join()) {
      throw new Error('the radio stopped answering')
    }

    return this.heard.slice(0, size)
  }

  /**
   * Finds out which radio it is.
   *
   * @param tries how often it is asked
   * @returns the radio, or null when no bootloader answers
   */
  async board(tries = 3): Promise<SikBoard | null> {
    try {
      await this.ask([CODE.SYNC])
      const [id, frequency] = await this.ask([CODE.DEVICE], 2)

      return { id: id!, frequency: frequency! }
    } catch {
      return tries > 1 ? this.board(tries - 1) : null
    }
  }

  /**
   * Goes to an address.
   *
   * @param at the address
   * @param banked whether the radio has more than 64 kB
   */
  private async go(at: number, banked: boolean): Promise<void> {
    const bytes = [at, at >> 8, at >> 16].map(byte => byte & 0xFF)
    await this.ask([CODE.ADDRESS, ...banked ? bytes : bytes.slice(0, 2)])
  }

  /**
   * Does something with each part of each block.
   *
   * @param blocks the blocks
   * @param how whether the radio is banked, the size of a part, and what is done
   * @param how.banked whether it is
   * @param how.size the size
   * @param how.act what is done
   */
  private async each(
    blocks: readonly HexBlock[], how: { banked: boolean, size: number, act: (part: Uint8Array) => Promise<void> },
  ): Promise<void> {
    for (const { at, data } of blocks) {
      // eslint-disable-next-line no-await-in-loop -- one after the other
      await this.go(at, how.banked)

      for (const part of partsOf(data, how.size)) {
        // eslint-disable-next-line no-await-in-loop -- one after the other
        await how.act(part)
      }
    }
  }

  /**
   * Reads a part back; throws when it is another.
   *
   * @param part the part
   */
  private async check(part: Uint8Array): Promise<void> {
    const read = await this.ask([CODE.READ, part.length], part.length)
    if (read.some((byte, i) => byte !== part[i])) {
      throw new Error('the radio did not keep the firmware')
    }
  }

  /**
   * Gives the radio a firmware, reads it back and starts it. Throws when that fails: the radio then waits for a firmware.
   *
   * @param blocks the firmware
   * @param banked whether the radio has more than 64 kB
   * @param tell hears how far it is (0 to 1)
   */
  async write(blocks: readonly HexBlock[], banked: boolean, tell: (done: number) => void): Promise<void> {
    const all = 2 * blocks.reduce((sum, { data }) => sum + data.length, 0)
    let done = 0
    const count = (part: Uint8Array): void => {
      done += part.length
      tell(done / all)
    }
    await this.ask([CODE.ERASE], 0, this.waits.erase)
    await this.each(blocks, {
      banked, size: WRITE,
      act: async part => {
        await this.ask([CODE.PROGRAM, part.length, ...part])
        count(part)
      },
    })
    await this.each(blocks, {
      banked, size: READ,
      act: async part => {
        await this.check(part)
        count(part)
      },
    })
    await this.stream.write(Uint8Array.from([CODE.REBOOT]))
  }
}
