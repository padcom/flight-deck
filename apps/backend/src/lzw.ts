// LZW as TIFF files have it (the codes' highest bits first).

/** The code that starts anew, and the one that ends. */
const CLEAR = 256
const END = 257

/** The bytes by themselves, and room for the two codes. */
const SINGLES = Array.from({ length: 258 }, (_, i): Buffer => Buffer.from([i & 0xff]))

/**
 * How long the next code is.
 *
 * @param known how many codes there are
 * @returns bits
 */
function bitsFor(known: number): number {
  return Math.min(12, Math.max(9, Math.floor(Math.log2(known + 1)) + 1))
}

/** What unpacks. */
class Unpacker {
  readonly out: Buffer[] = []
  private table = [...SINGLES]
  private before: Buffer | null = null

  /**
   * How long the next code is.
   *
   * @returns bits
   */
  bits(): number {
    return bitsFor(this.table.length)
  }

  /**
   * Takes a code.
   *
   * @param code the code
   */
  take(code: number): void {
    if (code === CLEAR) {
      this.table = [...SINGLES]
      this.before = null
    } else {
      this.put(code)
    }
  }

  /**
   * Puts out what a code stands for.
   *
   * @param code the code
   */
  private put(code: number): void {
    const { before } = this
    const entry = this.table[code] ?? Unpacker.longer(before, before)
    this.out.push(entry)

    if (before !== null) {
      this.table.push(Unpacker.longer(before, entry))
    }
    this.before = entry
  }

  /**
   * What was put out before, and the first byte of something.
   *
   * @param before what was
   * @param next the something
   * @returns the bytes
   */
  private static longer(before: Buffer | null, next: Buffer | null): Buffer {
    if (before === null || next === null) {
      throw new Error('bad LZW')
    }

    return Buffer.concat([before, next.subarray(0, 1)])
  }
}

/**
 * Unpacks.
 *
 * @param data what is packed
 * @returns what it was
 */
export function unLzw(data: Uint8Array): Buffer {
  const unpacker = new Unpacker()
  let [at, code] = [0, CLEAR]
  while (code !== END) {
    unpacker.take(code)
    const bits = unpacker.bits()
    const byte = at >> 3
    const three = data[byte]! << 16 | data[byte + 1]! << 8 | data[byte + 2]!
    code = at + bits > data.length * 8 ? END : three >> 24 - (at & 7) - bits & (1 << bits) - 1
    at += bits
  }

  return Buffer.concat(unpacker.out)
}
