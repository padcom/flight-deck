import { MavParamType, MavProtocolCapability } from '@flight-deck/mavlink'
import { expect, it } from 'vitest'
import { ParamEncoding, ParamError, TypedParamValue, decodeParam, encodeParam, encodingOf, sameParam, showParam } from './params'

/**
 * A value encoded and decoded again, as text.
 *
 * @param v the value
 * @param e the encoding
 * @returns the text
 */
function roundTrip(v: TypedParamValue, e: ParamEncoding): string {
  return showParam(decodeParam(encodeParam(v, e), v.type, e))
}

/**
 * The code of the error encoding gives, or "ok".
 *
 * @param v the value
 * @param e the encoding
 * @returns the code
 */
function codeOf(v: TypedParamValue, e: ParamEncoding): string {
  try {
    encodeParam(v, e)

    return 'ok'
  } catch (error) {
    if (error instanceof ParamError) {
      return error.code
    }
    throw error
  }
}

it('decode NaN, infinities and out-of-range wire values without panicking (clamped)', () => {
  // Whatever a link delivers, decoding doesn't fail.
  expect(showParam(decodeParam(Number.NaN, MavParamType.INT32, ParamEncoding.CCast))).toBe('0')
  expect(showParam(decodeParam(Infinity, MavParamType.INT8, ParamEncoding.CCast))).toBe('127')
  expect(showParam(decodeParam(-Infinity, MavParamType.UINT16, ParamEncoding.CCast))).toBe('0')
  expect(showParam(decodeParam(Math.fround(1.0e30), MavParamType.INT32, ParamEncoding.CCast))).toBe('2147483647')
  expect(showParam(decodeParam(Math.fround(1.0e30), MavParamType.INT64, ParamEncoding.CCast))).toBe('9000000000000000')
})

it('round-trip integers of every width in both encodings', () => {
  for (const e of [ParamEncoding.Bytewise, ParamEncoding.CCast]) {
    expect(roundTrip(TypedParamValue.int(-5, MavParamType.INT8), e)).toBe('-5')
    expect(roundTrip(TypedParamValue.int(250, MavParamType.UINT8), e)).toBe('250')
    expect(roundTrip(TypedParamValue.int(-32768, MavParamType.INT16), e)).toBe('-32768')
    expect(roundTrip(TypedParamValue.int(65535, MavParamType.UINT16), e)).toBe('65535')
    expect(roundTrip(TypedParamValue.int(16_777_216, MavParamType.INT32), e)).toBe('16777216')
  }
})

it('carry all 32 bits bytewise, NaN patterns included', () => {
  // These aren't exact as floats, and some are NaN bit patterns: bytewise still carries them.
  for (const v of [16_777_217, -1, -2_147_483_648, 2_147_483_647]) {
    expect(roundTrip(TypedParamValue.int(v, MavParamType.INT32), ParamEncoding.Bytewise)).toBe(`${v}`)
  }
  // Adapted from Pikoc, a platform limit: 2_139_095_041 (0x7F800001) is a SIGNALLING NaN as a float32, and a JS number
  // can't hold one: reading it into a number quiets it (0x7FC00001). Quiet NaN patterns (-1 above) do survive.
  expect(roundTrip(TypedParamValue.int(2_139_095_041, MavParamType.INT32), ParamEncoding.Bytewise)).toBe('2143289345')
  expect(roundTrip(TypedParamValue.int(4_294_967_295, MavParamType.UINT32), ParamEncoding.Bytewise)).toBe('4294967295')
  // The float of a bytewise 1 is a denormal, not 1.0.
  expect(encodeParam(TypedParamValue.int(1, MavParamType.INT32), ParamEncoding.Bytewise) < 1e-40).toBe(true)
})

it('refuse values that don\'t fit or that C-cast can\'t carry exactly', () => {
  expect(codeOf(TypedParamValue.int(256, MavParamType.UINT8), ParamEncoding.Bytewise)).toBe('OUT_OF_RANGE')
  expect(codeOf(TypedParamValue.int(-1, MavParamType.UINT16), ParamEncoding.CCast)).toBe('OUT_OF_RANGE')
  expect(codeOf(TypedParamValue.int(16_777_217, MavParamType.INT32), ParamEncoding.CCast)).toBe('NOT_EXACT')
  expect(codeOf(TypedParamValue.int(1, MavParamType.INT64), ParamEncoding.CCast)).toBe('UNSUPPORTED_TYPE')
})

it('carry reals as the float that travels', () => {
  for (const e of [ParamEncoding.Bytewise, ParamEncoding.CCast]) {
    expect(roundTrip(TypedParamValue.real(0.1, MavParamType.REAL32), e))
      .toBe(showParam(TypedParamValue.real(0.1, MavParamType.REAL32)))
  }
  expect(sameParam(
    TypedParamValue.real(0.1, MavParamType.REAL32),
    TypedParamValue.real(Math.fround(0.1), MavParamType.REAL32),
  )).toBe(true)
  expect(sameParam(TypedParamValue.int(1, MavParamType.INT32), TypedParamValue.real(1, MavParamType.REAL32))).toBe(false)
})

it('read the encoding from AUTOPILOT_VERSION capabilities', () => {
  expect(encodingOf(BigInt(MavProtocolCapability.PARAM_ENCODE_BYTEWISE))).toBe(ParamEncoding.Bytewise)
  const cCast = BigInt(MavProtocolCapability.PARAM_ENCODE_C_CAST | MavProtocolCapability.MAVLINK2)
  expect(encodingOf(cCast)).toBe(ParamEncoding.CCast)
  expect(encodingOf(0n)).toBe(null)
})
