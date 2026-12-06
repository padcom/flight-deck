// Little-endian reads and writes at an offset, as MAVLink lays out payloads. Reads past the end give 0: MAVLink 2
// senders drop the payload's trailing zero bytes (and v1 senders may not know about extension fields), so a short
// payload means zeros, not an error. Writes must fit: the encoders size their buffers, so a `RangeError` is a bug.

/** Where a value cut short by the end of a payload is put together (zeros after the end). */
const SCRATCH = new Uint8Array(8)
const SCRATCH_VIEW = new DataView(SCRATCH.buffer)

/**
 * The byte at `at`, or 0 past the end.
 *
 * @param b the bytes
 * @param at where
 * @returns the byte
 */
export function byteAt(b: Uint8Array, at: number): number {
  return b[at] ?? 0
}

/**
 * `n` bytes at `at`, zero-extended past the end of `b`: a view of `b` itself when they're all there, else the scratch
 * buffer (valid until the next short read).
 *
 * @param b the bytes
 * @param at where
 * @param n how many
 * @returns a view of the bytes
 */
function span(b: Uint8Array, at: number, n: number): DataView {
  if (at + n <= b.length) {
    return new DataView(b.buffer, b.byteOffset + at, n)
  }
  for (let i = 0; i < n; i++) {
    SCRATCH[i] = byteAt(b, at + i)
  }

  return SCRATCH_VIEW
}

/**
 * An unsigned little-endian integer of `n` bytes (at most 6) at `at`.
 *
 * @param b the bytes
 * @param at where
 * @param n how many bytes
 * @returns the value
 */
export function readUint(b: Uint8Array, at: number, n: number): number {
  let v = 0
  for (let i = n - 1; i >= 0; i--) {
    v = v * 256 + byteAt(b, at + i)
  }

  return v
}

/**
 * A uint8_t.
 *
 * @param b the bytes
 * @param at where
 * @returns the value
 */
export function readU8(b: Uint8Array, at: number): number {
  return byteAt(b, at)
}

/**
 * An int8_t.
 *
 * @param b the bytes
 * @param at where
 * @returns the value
 */
export function readI8(b: Uint8Array, at: number): number {
  return span(b, at, 1).getInt8(0)
}

/**
 * A uint16_t.
 *
 * @param b the bytes
 * @param at where
 * @returns the value
 */
export function readU16(b: Uint8Array, at: number): number {
  return span(b, at, 2).getUint16(0, true)
}

/**
 * An int16_t.
 *
 * @param b the bytes
 * @param at where
 * @returns the value
 */
export function readI16(b: Uint8Array, at: number): number {
  return span(b, at, 2).getInt16(0, true)
}

/**
 * A uint32_t.
 *
 * @param b the bytes
 * @param at where
 * @returns the value
 */
export function readU32(b: Uint8Array, at: number): number {
  return span(b, at, 4).getUint32(0, true)
}

/**
 * An int32_t.
 *
 * @param b the bytes
 * @param at where
 * @returns the value
 */
export function readI32(b: Uint8Array, at: number): number {
  return span(b, at, 4).getInt32(0, true)
}

/**
 * A uint64_t.
 *
 * @param b the bytes
 * @param at where
 * @returns the value
 */
export function readU64(b: Uint8Array, at: number): bigint {
  return span(b, at, 8).getBigUint64(0, true)
}

/**
 * An int64_t.
 *
 * @param b the bytes
 * @param at where
 * @returns the value
 */
export function readI64(b: Uint8Array, at: number): bigint {
  return span(b, at, 8).getBigInt64(0, true)
}

/**
 * A float.
 *
 * @param b the bytes
 * @param at where
 * @returns the value
 */
export function readF32(b: Uint8Array, at: number): number {
  return span(b, at, 4).getFloat32(0, true)
}

/**
 * A double.
 *
 * @param b the bytes
 * @param at where
 * @returns the value
 */
export function readF64(b: Uint8Array, at: number): number {
  return span(b, at, 8).getFloat64(0, true)
}

const UTF8 = new TextDecoder('utf-8')

/**
 * Text up to the first NUL (or `n` bytes), as `char[n]` fields hold it; invalid UTF-8 becomes U+FFFD, as
 * node-mavlink's `Buffer.toString('utf8')` does.
 *
 * @param b the bytes
 * @param at where
 * @param n the field's length
 * @returns the text
 */
export function readChars(b: Uint8Array, at: number, n: number): string {
  const field = b.subarray(Math.min(at, b.length), Math.min(at + n, b.length))
  const nul = field.indexOf(0)

  return UTF8.decode(nul < 0 ? field : field.subarray(0, nul))
}

/**
 * A view of `b`'s bytes.
 *
 * @param b the bytes
 * @returns the view
 */
function view(b: Uint8Array): DataView {
  return new DataView(b.buffer, b.byteOffset, b.length)
}

/**
 * Writes the low `n` bytes of `v` (an integer, negative ones in two's complement), little-endian.
 *
 * @param b the bytes
 * @param at where
 * @param n how many bytes (at most 8)
 * @param v the value
 */
export function writeUint(b: Uint8Array, at: number, n: number, v: number): void {
  if (at + n > b.length) {
    throw new RangeError(`mavlink bytes: ${n} bytes at ${at} don't fit in ${b.length}`)
  }
  let x = BigInt.asUintN(n * 8, BigInt(Math.trunc(v)))
  for (let i = 0; i < n; i++) {
    b[at + i] = Number(x & 0xFFn)
    x >>= 8n
  }
}

/**
 * Writes a uint64_t.
 *
 * @param b the bytes
 * @param at where
 * @param v the value
 */
export function writeU64(b: Uint8Array, at: number, v: bigint): void {
  view(b).setBigUint64(at, BigInt.asUintN(64, v), true)
}

/**
 * Writes an int64_t.
 *
 * @param b the bytes
 * @param at where
 * @param v the value
 */
export function writeI64(b: Uint8Array, at: number, v: bigint): void {
  view(b).setBigInt64(at, BigInt.asIntN(64, v), true)
}

/**
 * Writes a float.
 *
 * @param b the bytes
 * @param at where
 * @param v the value
 */
export function writeF32(b: Uint8Array, at: number, v: number): void {
  view(b).setFloat32(at, v, true)
}

/**
 * Writes a double.
 *
 * @param b the bytes
 * @param at where
 * @param v the value
 */
export function writeF64(b: Uint8Array, at: number, v: number): void {
  view(b).setFloat64(at, v, true)
}

const UTF8_OUT = new TextEncoder()

/**
 * `s` as UTF-8 in `n` bytes, cut at `n` (the rest of the field stays 0).
 *
 * @param b the bytes
 * @param at where
 * @param n the field's length
 * @param s the text
 */
export function writeChars(b: Uint8Array, at: number, n: number, s: string): void {
  const bytes = UTF8_OUT.encode(s)
  b.set(bytes.subarray(0, Math.min(bytes.length, n)), at)
}

/**
 * Copies `src` into `dst` at `at`.
 *
 * @param dst where to
 * @param src what
 * @param at the offset in `dst`
 */
export function copyInto(dst: Uint8Array, src: Uint8Array, at: number): void {
  dst.set(src, at)
}

/**
 * Bytes as lowercase hex.
 *
 * @param b the bytes
 * @returns the hex
 */
export function toHex(b: Uint8Array): string {
  return [...b].map(x => x.toString(16).padStart(2, '0')).join('')
}

/**
 * Bytes from hex (whitespace ignored).
 *
 * @param text the hex
 * @returns the bytes
 */
export function fromHex(text: string): Uint8Array {
  const clean = text.replaceAll(/\s+/gu, '')
  const out = new Uint8Array(clean.length / 2)
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16)
  }

  return out
}
