// SHA-256 (FIPS 180-4), synchronous: MAVLink 2 signatures are computed per frame, on the receive path, and WebCrypto's
// digest is asynchronous.

const K = Uint32Array.from([
  0x428A2F98,
  0x71374491,
  0xB5C0FBCF,
  0xE9B5DBA5,
  0x3956C25B,
  0x59F111F1,
  0x923F82A4,
  0xAB1C5ED5,
  0xD807AA98,
  0x12835B01,
  0x243185BE,
  0x550C7DC3,
  0x72BE5D74,
  0x80DEB1FE,
  0x9BDC06A7,
  0xC19BF174,
  0xE49B69C1,
  0xEFBE4786,
  0x0FC19DC6,
  0x240CA1CC,
  0x2DE92C6F,
  0x4A7484AA,
  0x5CB0A9DC,
  0x76F988DA,
  0x983E5152,
  0xA831C66D,
  0xB00327C8,
  0xBF597FC7,
  0xC6E00BF3,
  0xD5A79147,
  0x06CA6351,
  0x14292967,
  0x27B70A85,
  0x2E1B2138,
  0x4D2C6DFC,
  0x53380D13,
  0x650A7354,
  0x766A0ABB,
  0x81C2C92E,
  0x92722C85,
  0xA2BFE8A1,
  0xA81A664B,
  0xC24B8B70,
  0xC76C51A3,
  0xD192E819,
  0xD6990624,
  0xF40E3585,
  0x106AA070,
  0x19A4C116,
  0x1E376C08,
  0x2748774C,
  0x34B0BCB5,
  0x391C0CB3,
  0x4ED8AA4A,
  0x5B9CCA4F,
  0x682E6FF3,
  0x748F82EE,
  0x78A5636F,
  0x84C87814,
  0x8CC70208,
  0x90BEFFFA,
  0xA4506CEB,
  0xBEF9A3F7,
  0xC67178F2,
])

const H0 = [0x6A09E667, 0xBB67AE85, 0x3C6EF372, 0xA54FF53A, 0x510E527F, 0x9B05688C, 0x1F83D9AB, 0x5BE0CD19]

const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n))

/**
 * The message schedule of one 64-byte block.
 *
 * @param data the padded message
 * @param at where the block starts
 * @returns the 64 words
 */
function schedule(data: DataView, at: number): Uint32Array {
  const w = new Uint32Array(64)
  for (let i = 0; i < 16; i++) {
    w[i] = data.getUint32(at + i * 4)
  }

  for (let i = 16; i < 64; i++) {
    const a = w[i - 15]!
    const b = w[i - 2]!
    const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3)
    const s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10)
    w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0
  }

  return w
}

/**
 * One round of the compression function.
 *
 * @param v the working variables a…h (changed in place)
 * @param k the round constant plus the scheduled word
 */
function round(v: number[], k: number): void {
  const [a, b, c, d, e, f, g, h] = v as [number, number, number, number, number, number, number, number]
  const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + k) >>> 0
  const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0
  v.splice(0, 8, (t1 + t2) >>> 0, a, b, c, (d + t1) >>> 0, e, f, g)
}

/**
 * The message padded to whole blocks, with its bit length at the end.
 *
 * @param message the message
 * @returns the padded message
 */
function pad(message: Uint8Array): DataView {
  const length = Math.ceil((message.length + 9) / 64) * 64
  const padded = new Uint8Array(length)
  padded.set(message)
  padded[message.length] = 0x80
  const view = new DataView(padded.buffer)
  view.setUint32(length - 8, Math.floor(message.length / 0x20000000))
  view.setUint32(length - 4, (message.length * 8) >>> 0)

  return view
}

/**
 * The SHA-256 of `message` (a string is taken as UTF-8).
 *
 * @param message the message
 * @returns the 32-byte digest
 */
export function sha256(message: Uint8Array | string): Uint8Array {
  const data = pad(typeof message === 'string' ? new TextEncoder().encode(message) : message)
  const hash = [...H0]
  for (let at = 0; at < data.byteLength; at += 64) {
    const w = schedule(data, at)
    const v = [...hash]
    for (let i = 0; i < 64; i++) {
      round(v, (K[i]! + w[i]!) >>> 0)
    }
    hash.forEach((x, i) => (hash[i] = (x + v[i]!) >>> 0))
  }
  const out = new DataView(new ArrayBuffer(32))
  hash.forEach((x, i) => out.setUint32(i * 4, x))

  return new Uint8Array(out.buffer)
}
