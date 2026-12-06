// MAVLink's checksum: CRC-16/MCRF4XX (polynomial 0x1021 reflected, initial 0xFFFF), the X.25 CRC node-mavlink and
// mavlink-mappings call x25crc; and the CRC-32 ArduPilot gives for a file (MAVLink FTP CalcFileCRC32).

/**
 * Takes one byte into an X.25 CRC.
 *
 * @param crc the CRC so far
 * @param byte the byte
 * @returns the new CRC
 */
function x25byte(crc: number, byte: number): number {
  let tmp = (byte ^ (crc & 0xFF)) & 0xFF
  tmp = (tmp ^ (tmp << 4)) & 0xFF

  return ((crc >> 8) ^ (tmp << 8) ^ (tmp << 3) ^ (tmp >> 4)) & 0xFFFF
}

/**
 * The CRC of `b[from, to)`, then of the CRC-extra byte `magic` when given.
 *
 * @param b the bytes
 * @param from the first byte
 * @param to past the last byte
 * @param magic CRC-extra
 * @returns the CRC
 */
export function x25crc(b: Uint8Array, from: number, to: number, magic: number | null = null): number {
  const crc = b.subarray(from, to).reduce(x25byte, 0xFFFF)

  return magic === null ? crc : x25byte(crc, magic)
}

/** The CRC-32 table (polynomial 0x04C11DB7, reflected). */
const CRC32_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) {
    c = (c & 1) === 0 ? c >>> 1 : 0xEDB88320 ^ (c >>> 1)
  }

  return c >>> 0
})

/**
 * A running CRC-32 as ArduPilot's `crc_crc32` computes it: the usual polynomial with no inversion at the start and none
 * at the end. The CRC of a file is the CRC of its first part carried on over the rest, so a download that goes on from
 * what an earlier try fetched continues from the CRC of what it holds.
 */
export class Crc32 {
  private running: number

  /**
   * A running CRC-32.
   *
   * @param initial the CRC of the bytes before the ones `update` gets
   */
  constructor(initial = 0) {
    this.running = initial >>> 0
  }

  /**
   * Takes more bytes into the CRC.
   *
   * @param b the bytes
   */
  update(b: Uint8Array): void {
    let c = this.running
    for (const byte of b) {
      c = (CRC32_TABLE[(c ^ byte) & 0xFF]! ^ (c >>> 8)) >>> 0
    }
    this.running = c
  }

  /**
   * The CRC of the bytes given so far (32 bits).
   *
   * @returns the CRC of the bytes given so far (32 bits)
   */
  get crc(): number {
    return this.running
  }
}

/**
 * The ArduPilot CRC-32 of `b` in one go.
 *
 * @param b the bytes
 * @returns the CRC
 */
export function crc32Of(b: Uint8Array): number {
  const c = new Crc32()
  c.update(b)

  return c.crc
}
