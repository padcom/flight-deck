import { expect, it } from 'vitest'
import {
  readChars, readF32, readF64, readI16, readI32, readI64, readI8, readU16, readU32, readU64,
  writeChars, writeF32, writeF64, writeU64, writeUint,
} from './bytes'

it('reads back what it writes, signed and unsigned, 8 to 64 bits, floats', () => {
  const b = new Uint8Array(32)
  writeUint(b, 0, 2, -2)
  expect(readI16(b, 0)).toBe(-2)
  expect(readU16(b, 0)).toBe(0xFFFE)
  writeUint(b, 2, 4, -123456)
  expect(readI32(b, 2)).toBe(-123456)
  writeUint(b, 6, 1, 0x80)
  expect(readI8(b, 6)).toBe(-128)
  const big = 18_364_758_544_493_064_720n
  writeU64(b, 8, big)
  expect(readU64(b, 8)).toBe(big)
  expect(readI64(b, 8) < 0n).toBe(true)
  writeF32(b, 16, 1.5)
  expect(readF32(b, 16)).toBe(1.5)
  writeF64(b, 20, -0.1)
  expect(readF64(b, 20)).toBe(-0.1)
  writeUint(b, 28, 4, 0xDEADBEEF)
  expect(readU32(b, 28)).toBe(0xDEADBEEF)
})

it('reads zeros past the end of a short payload', () => {
  const b = Uint8Array.of(0x34, 0x12)
  expect(readU32(b, 0)).toBe(0x1234)
  expect(readF64(b, 8)).toBe(0)
})

it('writes char[n] cut and NUL-padded, reads up to the NUL', () => {
  const b = new Uint8Array(8)
  writeChars(b, 0, 8, 'ARMING_CHECK')
  expect(readChars(b, 0, 8)).toBe('ARMING_C')
  const c = new Uint8Array(8)
  writeChars(c, 0, 8, 'abc')
  expect(readChars(c, 0, 8)).toBe('abc')
  // Not UTF-8: U+FFFD for the bad byte, as node-mavlink decodes it.
  expect(readChars(Uint8Array.of(0x41, 0xE9, 0, 0), 0, 4)).toBe('A\u{FFFD}')
})
