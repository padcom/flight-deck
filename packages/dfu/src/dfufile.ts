// ST's DFU files (DfuSe, user manual UM0391): the parts of each of a chip's memories, with where each goes.
import type { HexBlock } from './ihex'

/** The lengths of a file's head, a memory's and a part's. */
const [HEAD, TARGET, ELEMENT] = [11, 274, 8]

/** Where a memory's head says which memory it is, and how many parts it has. */
const [ALTERNATE, COUNT] = [6, 270]

/** The flash, among the memories. */
const FLASH = 0

/**
 * The parts of a memory.
 *
 * @param view the file
 * @param from where its head is
 * @returns the parts, and where the next memory is
 */
function partsOf(view: DataView, from: number): { parts: HexBlock[], next: number } {
  const count = view.getUint32(from + COUNT, true)
  const parts: HexBlock[] = []
  let next = from + TARGET

  for (let i = 0; i < count; i += 1) {
    const size = view.getUint32(next + 4, true)
    parts.push({ at: view.getUint32(next, true), data: new Uint8Array(view.buffer, view.byteOffset + next + ELEMENT, size) })
    next += ELEMENT + size
  }

  return { parts, next }
}

/**
 * Reads a DFU file: what goes to the flash.
 *
 * @param data the file
 * @returns the blocks
 * @throws {Error} when it isn't one, or not all of it is there
 */
export function readDfu(data: Uint8Array): HexBlock[] {
  if (new TextDecoder().decode(data.subarray(0, 5)) !== 'DfuSe') {
    throw new Error('not a DFU file of ST\'s')
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const blocks: HexBlock[] = []
  let at = HEAD

  for (let left = view.getUint8(10); left > 0; left -= 1) {
    const alternate = view.getUint8(at + ALTERNATE)
    const { parts, next } = partsOf(view, at)
    blocks.push(...alternate === FLASH ? parts : [])
    at = next
  }

  return blocks
}
