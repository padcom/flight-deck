// Writing an STM32 in the bootloader of its ROM, over USB: the DFU class with ST's additions (DfuSe, application note AN3156).
// Each sector that gets bytes is erased, the bytes are written and read back, and the chip is started. Pure.
import type { HexBlock } from './ihex'

/** The chip's USB control transfers to its DFU interface. */
export interface DfuWire {
  /** Sends a request with bytes. */
  send(request: number, value: number, data: Uint8Array): Promise<void>
  /** Sends a request answered with bytes. */
  ask(request: number, value: number, length: number): Promise<Uint8Array>
}

/** A chip to write. */
export interface DfuChip {
  /** Speaks with it. */
  wire: DfuWire
  /** What it calls its flash memory: its address and sectors. */
  layout: string
  /** How many bytes it takes at once. */
  chunk: number
}

/** Where a writing is. */
export type DfuPhase = 'erase' | 'write' | 'verify'

/** What a writing needs besides. */
export interface DfuOptions {
  /** Hears where it is, and how much of that is done (0 to 1). */
  progress: (phase: DfuPhase, done: number) => void
  /** Waits (ms). */
  sleep: (ms: number) => Promise<void>
}

/** Why a chip was not written. */
export type DfuReason = 'layout' | 'range' | 'refused' | 'mismatch' | 'protected'

/** That a chip was not written. */
export class DfuError extends Error {
  /**
   * That a chip was not written.
   *
   * @param reason why
   */
  constructor(readonly reason: DfuReason) {
    super(reason)
  }
}

/** A part of the flash that is erased at once. */
export interface DfuSector {
  /** Its address. */
  at: number
  /** Its size. */
  size: number
}

/** The requests. */
const [DOWNLOAD, UPLOAD, STATUS, CLEAR, ABORT] = [1, 2, 3, 4, 6]

/** The states in which what was sent is still being taken, and that of an error. */
const TAKING = new Set([3, 4])
const ERROR = 10

/** ST's commands: where to go on, and erase a sector. */
const [GO_TO, ERASE] = [0x21, 0x41]

/** The block whose place is the address gone to. */
const FIRST_BLOCK = 2

/** What every chip writes at once, at most (the H7's flash word). */
const WORD = 32

/** Blocks nearer than this are written as one. */
const NEAR = 2048

/** How often a busy chip is asked again, at most. */
const PATIENCE = 2000

/** The status of a chip that must not be written. */
const PROTECTED = 8

/** The bytes of a unit. */
const UNITS: Record<string, number> = { 'B': 1, ' ': 1, 'K': 1024, 'M': 1_048_576 }

/**
 * The sectors of a list that may be erased and written (their letter is e to g).
 *
 * @param from where the first is
 * @param list the list: `04*016Kg,01*064Kg`
 * @returns the sectors
 */
function runsOf(from: number, list: string): DfuSector[] {
  const sectors: DfuSector[] = []
  let at = from

  for (const run of list.matchAll(/(?<count>\d+)\*(?<size>\d+)(?<unit>[BKM ])(?<can>[a-g])/gu)) {
    const { count, size, unit, can } = run.groups!
    const bytes = Number(size) * UNITS[unit!]!
    const first = at
    const all = Array.from({ length: Number(count) }, (_, i) => ({ at: first + i * bytes, size: bytes }))
    sectors.push(...all.filter(() => can! >= 'e'))
    at += all.length * bytes
  }

  return sectors
}

/**
 * The sectors of a flash, from what the chip calls it: `@Internal Flash  /0x08000000/04*016Kg,01*064Kg,07*128Kg`.
 *
 * @param layout what it calls it
 * @returns the sectors; none when it is not understood
 */
export function sectorsOf(layout: string): DfuSector[] {
  return [...layout.matchAll(/\/0x(?<from>[0-9a-f]+)\/(?<list>[^/]+)/giu)]
    .flatMap(({ groups }) => runsOf(Number.parseInt(groups!.from!, 16), groups!.list!))
}

/**
 * The blocks as they are written: whole words, and those near each other as one.
 *
 * @param blocks the blocks
 * @returns the blocks, in order
 */
export function wordsOf(blocks: readonly HexBlock[]): HexBlock[] {
  const joined: { at: number, end: number, parts: HexBlock[] }[] = []

  for (const block of blocks.toSorted((a, b) => a.at - b.at)) {
    const at = Math.floor(block.at / WORD) * WORD
    const end = Math.ceil((block.at + block.data.length) / WORD) * WORD
    const last = joined.at(-1)
    if (last !== undefined && at - last.end < NEAR) {
      last.end = Math.max(last.end, end)
      last.parts.push(block)
    } else {
      joined.push({ at, end, parts: [block] })
    }
  }

  return joined.map(({ at, end, parts }) => {
    const data = new Uint8Array(end - at).fill(0xFF)
    parts.forEach(part => data.set(part.data, part.at - at))

    return { at, data }
  })
}

/**
 * Why a chip did not take what was sent.
 *
 * @param status the status it told
 * @returns the error
 */
function refusalOf(status: number): DfuError {
  return new DfuError(status === PROTECTED ? 'protected' : 'refused')
}

/** A chip that is being written. */
class Writing {
  /**
   * A chip that is being written.
   *
   * @param chip the chip
   * @param options what it needs besides
   */
  constructor(private readonly chip: DfuChip, private readonly options: DfuOptions) {}

  /** Has the chip ready for a request, whatever it was doing. */
  async ready(): Promise<void> {
    const { wire } = this.chip
    const [, , , , state] = await wire.ask(STATUS, 0, 6)
    await wire.send(state === ERROR ? CLEAR : ABORT, 0, new Uint8Array(0))
  }

  /**
   * Waits until the chip took what was sent; throws when it did not.
   *
   * @param left how often it is asked again
   */
  private async taken(left: number): Promise<void> {
    const [status, low, middle, high, state] = await this.chip.wire.ask(STATUS, 0, 6)
    if (status !== 0) {
      throw refusalOf(status!)
    }
    if (TAKING.has(state!) && left > 0) {
      await this.options.sleep(low! + middle! * 256 + high! * 65_536)
      await this.taken(left - 1)
    }
  }

  /**
   * Sends the chip something and waits until it took it.
   *
   * @param block the block's number; 0 for a command
   * @param data the bytes
   */
  private async give(block: number, data: Uint8Array): Promise<void> {
    await this.chip.wire.send(DOWNLOAD, block, data)
    await this.taken(PATIENCE)
  }

  /**
   * Gives the chip a command about an address.
   *
   * @param command the command
   * @param at the address
   * @returns once it took it
   */
  private command(command: number, at: number): Promise<void> {
    return this.give(0, Uint8Array.of(command, at & 255, (at >>> 8) & 255, (at >>> 16) & 255, at >>> 24))
  }

  /**
   * Erases sectors.
   *
   * @param sectors the sectors
   */
  async erase(sectors: readonly DfuSector[]): Promise<void> {
    for (const [i, { at }] of sectors.entries()) {
      this.options.progress('erase', i / sectors.length)
      // eslint-disable-next-line no-await-in-loop -- one after the other
      await this.command(ERASE, at)
    }
  }

  /**
   * Does something with each piece of the blocks.
   *
   * @param phase what it is
   * @param blocks the blocks
   * @param start has the chip ready for a block's pieces
   * @param each does it with a piece, given the piece's number
   */
  async through(
    phase: DfuPhase, blocks: readonly HexBlock[], start: (at: number) => Promise<void>,
    each: (number: number, piece: Uint8Array) => Promise<void>,
  ): Promise<void> {
    const { chunk } = this.chip
    const total = blocks.reduce((sum, block) => sum + block.data.length, 0)
    let done = 0

    /* eslint-disable no-await-in-loop -- one after the other */
    for (const { at, data } of blocks) {
      await start(at)

      for (let from = 0; from < data.length; from += chunk) {
        this.options.progress(phase, done / total)
        const piece = data.subarray(from, from + chunk)
        await each(FIRST_BLOCK + from / chunk, piece)
        done += piece.length
      }
    }
    /* eslint-enable no-await-in-loop */
  }

  /**
   * Writes blocks.
   *
   * @param blocks the blocks
   * @returns once they are written
   */
  write(blocks: readonly HexBlock[]): Promise<void> {
    return this.through('write', blocks, at => this.command(GO_TO, at), (n, piece) => this.give(n, piece))
  }

  /**
   * Reads blocks back; throws when they are not what was written.
   *
   * @param blocks the blocks
   */
  async verify(blocks: readonly HexBlock[]): Promise<void> {
    await this.ready()
    await this.through('verify', blocks, async at => {
      await this.command(GO_TO, at)
      await this.ready()
    }, async (n, piece) => {
      const read = await this.chip.wire.ask(UPLOAD, n, piece.length)
      if (piece.some((byte, i) => byte !== read[i])) {
        throw new DfuError('mismatch')
      }
    })
    await this.ready()
  }

  /**
   * Starts what was written. The chip may be gone before it answers.
   *
   * @param at where it is
   */
  async start(at: number): Promise<void> {
    await this.command(GO_TO, at)

    try {
      await this.chip.wire.send(DOWNLOAD, 0, new Uint8Array(0))
      await this.chip.wire.ask(STATUS, 0, 6)
    } catch {
      // It is gone: it starts.
    }
  }
}

/**
 * The sectors that blocks are in; throws when they are not all in some.
 *
 * @param sectors every sector
 * @param blocks the blocks
 * @returns the sectors
 */
function sectorsIn(sectors: readonly DfuSector[], blocks: readonly HexBlock[]): DfuSector[] {
  const overlap = (s: DfuSector, b: HexBlock): number => (
    Math.max(0, Math.min(s.at + s.size, b.at + b.data.length) - Math.max(s.at, b.at)))
  if (sectors.length === 0) {
    throw new DfuError('layout')
  }
  if (blocks.some(b => sectors.reduce((sum, s) => sum + overlap(s, b), 0) < b.data.length)) {
    throw new DfuError('range')
  }

  return sectors.filter(s => blocks.some(b => overlap(s, b) > 0))
}

/**
 * Writes a firmware to a chip and starts it; throws when that fails.
 *
 * @param chip the chip
 * @param firmware the firmware
 * @param options what it needs besides
 */
export async function writeDfu(chip: DfuChip, firmware: readonly HexBlock[], options: DfuOptions): Promise<void> {
  const blocks = wordsOf(firmware)
  const sectors = sectorsOf(chip.layout)
  const erased = sectorsIn(sectors, blocks)
  const writing = new Writing(chip, options)
  await writing.ready()
  await writing.erase(erased)
  await writing.write(blocks)
  await writing.verify(blocks)
  await writing.start(sectors[0]!.at)
}
