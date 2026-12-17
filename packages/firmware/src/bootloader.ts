// The upload protocol of the bootloader that ArduPilot's boards have (PX4's): a command and an end byte go out, the answer
// comes back with a sync byte and a result. The board is identified, erased, written 252 bytes at a time, checked by a CRC over
// its whole flash, and rebooted into what was written.
import { type ByteStream, TimeoutError, chunks, delay, withTimeout } from '@flight-deck/mavlink'

/** The bytes of the protocol. */
export const Boot = {
  OK: 0x10, FAILED: 0x11, INSYNC: 0x12, INVALID: 0x13, BAD_SILICON: 0x14, EOC: 0x20,
  GET_SYNC: 0x21, GET_DEVICE: 0x22, CHIP_ERASE: 0x23, PROG_MULTI: 0x27, GET_CRC: 0x29, REBOOT: 0x30,
} as const

/** What GET_DEVICE is asked for. */
export const Info = { REVISION: 1, BOARD: 2, BOARD_REVISION: 3, FLASH_SIZE: 4 } as const

/** The most bytes of one PROG_MULTI. */
export const PROG_MAX = 252

/** The oldest revision of the protocol spoken here (the first with the CRC). */
export const OLDEST_REVISION = 3

/** How long each step may take (ms): an H7's whole flash takes the better part of a minute to erase. */
const WAIT = { answer: 2000, erase: 90_000, crc: 10_000 }

/**
 * How often a sign of life is asked again while none comes (ms): a bootloader just started on USB may hold back its first
 * answer until it is asked again (a MatekH7A3 on macOS).
 */
const SYNC_AGAIN_MS = 200

/** How long late answers to the earlier asks are waited for once one came, to be dropped (ms). */
const SYNC_SETTLE_MS = 50

/** What went wrong with the bootloader. */
export type BootFault = 'silent' | 'closed' | 'refused' | 'garbled' | 'mismatch'

/** The bootloader did not do what it was asked. */
export class BootError extends Error {
  /**
   * A fault.
   *
   * @param fault what went wrong
   */
  constructor(readonly fault: BootFault) {
    super(`the bootloader: ${fault}`)
    this.name = 'BootError'
  }
}

/** What a bootloader says of its board. */
export interface BootBoard {
  /** The protocol's revision. */
  revision: number
  /** The board id. */
  boardId: number
  /** The board's own revision. */
  boardRevision: number
  /** How much flash there is for a firmware (bytes). */
  flashSize: number
}

/**
 * The CRC-32 the bootloader keeps: the usual polynomial, from 0, not inverted at the end.
 *
 * @param bytes the bytes
 * @param from the CRC of what came before
 * @returns the CRC
 */
export function bootCrc(bytes: Iterable<number>, from = 0): number {
  let crc = from

  for (const byte of bytes) {
    crc ^= byte

    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc >>> 1 ^ 0xEDB88320 * (crc & 1)
    }
  }

  return crc >>> 0
}

/**
 * The CRC of a board's whole flash with an image in it: what is after the image is erased (0xFF).
 *
 * @param image the image
 * @param flashSize the flash (bytes)
 * @returns the CRC
 */
export function flashCrc(image: Uint8Array, flashSize: number): number {
  return bootCrc(new Uint8Array(Math.max(0, flashSize - image.length)).fill(0xFF), bootCrc(image))
}

/** A bootloader at the far end of a stream. */
export class Bootloader {
  private received: number[] = []
  private ended = false
  private wake: () => void = () => undefined

  /**
   * A bootloader; the stream is read from now on.
   *
   * @param stream the stream
   */
  constructor(private readonly stream: ByteStream) {
    void this.pump()
  }

  /**
   * Asks for a sign of life; throws when there's none (the board runs its firmware, or is something else).
   *
   * @param waitMs how long to wait
   */
  async sync(waitMs: number): Promise<void> {
    const until = Date.now() + waitMs
    this.received = []

    // eslint-disable-next-line no-await-in-loop -- one ask after the other
    while (!await this.answered(Math.min(SYNC_AGAIN_MS, until - Date.now()))) {
      if (Date.now() >= until) {
        throw new BootError('silent')
      }
    }
    await delay(SYNC_SETTLE_MS)
    this.received = []
  }

  /**
   * Asks once for a sign of life.
   *
   * @param waitMs how long to wait
   * @returns false when nothing came; throws when something else did
   */
  private async answered(waitMs: number): Promise<boolean> {
    await this.send([Boot.GET_SYNC])

    try {
      await this.answer(Math.max(0, waitMs))

      return true
    } catch (error) {
      if (error instanceof BootError && error.fault === 'silent') {
        return false
      }
      throw error
    }
  }

  /**
   * What the board is.
   *
   * @returns what it says
   */
  async identify(): Promise<BootBoard> {
    const revision = await this.device(Info.REVISION)
    const boardId = await this.device(Info.BOARD)
    const boardRevision = await this.device(Info.BOARD_REVISION)
    const flashSize = await this.device(Info.FLASH_SIZE)

    return { revision, boardId, boardRevision, flashSize }
  }

  /** Erases the firmware. */
  async erase(): Promise<void> {
    await this.send([Boot.CHIP_ERASE])
    await this.answer(WAIT.erase)
  }

  /**
   * Writes an image.
   *
   * @param image the image, in whole words
   * @param progress hears how much is written (bytes)
   */
  async program(image: Uint8Array, progress: (written: number) => void): Promise<void> {
    for (let at = 0; at < image.length; at += PROG_MAX) {
      const part = image.subarray(at, at + PROG_MAX)
      // eslint-disable-next-line no-await-in-loop -- one part after the other
      await this.send([Boot.PROG_MULTI, part.length, ...part])
      // eslint-disable-next-line no-await-in-loop -- one part after the other
      await this.answer(WAIT.answer)
      progress(at + part.length)
    }
  }

  /**
   * Checks what the flash holds; throws when it is not the image.
   *
   * @param image the image
   * @param flashSize the flash (bytes)
   */
  async verify(image: Uint8Array, flashSize: number): Promise<void> {
    await this.send([Boot.GET_CRC])
    const crc = await this.word(WAIT.crc)
    await this.answer(WAIT.answer)

    if (crc !== flashCrc(image, flashSize)) {
      throw new BootError('mismatch')
    }
  }

  /** Starts the firmware (no answer is waited for: the board is gone). */
  async reboot(): Promise<void> {
    await this.send([Boot.REBOOT])
  }

  /** Closes the stream. */
  close(): void {
    this.stream.close()
  }

  /** Takes in what the stream gives, until it ends. */
  private async pump(): Promise<void> {
    try {
      for await (const chunk of chunks(this.stream)) {
        this.received.push(...chunk)
        this.wake()
      }
    } catch {
      // The port failed (unplugged): as good as closed.
    }
    this.ended = true
    this.wake()
  }

  /**
   * Sends a command.
   *
   * @param command the command's bytes, without the end byte
   */
  private async send(command: number[]): Promise<void> {
    try {
      await this.stream.write(Uint8Array.of(...command, Boot.EOC))
    } catch {
      throw new BootError('closed')
    }
  }

  /**
   * The next bytes.
   *
   * @param count how many
   * @param waitMs how long to wait for them
   * @returns the bytes
   */
  private async take(count: number, waitMs: number): Promise<number[]> {
    const until = Date.now() + waitMs

    while (this.received.length < count) {
      if (this.ended) {
        throw new BootError('closed')
      }
      // eslint-disable-next-line no-await-in-loop -- until enough came
      await this.more(until - Date.now())
    }

    return this.received.splice(0, count)
  }

  /**
   * Waits for more bytes, or the end.
   *
   * @param waitMs how long to wait
   */
  private async more(waitMs: number): Promise<void> {
    const woken = new Promise<void>(resolve => {
      this.wake = resolve
    })

    try {
      await withTimeout(woken, Math.max(0, waitMs))
    } catch (error) {
      throw error instanceof TimeoutError ? new BootError('silent') : error
    }
  }

  /**
   * The answer that ends a command; throws when it is not "OK".
   *
   * @param waitMs how long to wait
   */
  private async answer(waitMs: number): Promise<void> {
    const [sync, result] = await this.take(2, waitMs)
    if (sync !== Boot.INSYNC) {
      throw new BootError('garbled')
    }
    if (result !== Boot.OK) {
      throw new BootError('refused')
    }
  }

  /**
   * A word of an answer.
   *
   * @param waitMs how long to wait
   * @returns the word (little-endian, unsigned)
   */
  private async word(waitMs: number): Promise<number> {
    const bytes = await this.take(4, waitMs)

    return bytes.reduceRight((value, byte) => value * 256 + byte, 0)
  }

  /**
   * One of the things the board says of itself.
   *
   * @param what which (`Info`)
   * @returns the value
   */
  private async device(what: number): Promise<number> {
    await this.send([Boot.GET_DEVICE, what])
    const value = await this.word(WAIT.answer)
    await this.answer(WAIT.answer)

    return value
  }
}
