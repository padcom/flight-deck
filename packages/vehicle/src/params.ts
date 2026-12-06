// Typed parameter values: PARAM_VALUE and PARAM_SET carry every parameter in a float field, with its MAV_PARAM_TYPE
// beside it. How an integer travels in that float depends on the autopilot: bytewise (PX4: the integer's bytes are the
// float's bytes) or C-cast (ArduPilot: the float's value is the integer's value). Nothing is silently coerced: a value
// that doesn't fit its type, or that the encoding can't carry exactly, is an error.
import { MavParamType, MavProtocolCapability, readF32, readUint, writeF32, writeUint } from '@flight-deck/mavlink'

/** How an autopilot puts integers in a parameter's float field. */
export type ParamEncoding = 'Bytewise' | 'CCast'

/** The encodings: the integer's bytes are the float's bytes, or the float's value is the integer's value. */
export const ParamEncoding = { Bytewise: 'Bytewise', CCast: 'CCast' } as const

/**
 * The encoding an autopilot reports in AUTOPILOT_VERSION's `capabilities`.
 *
 * @param capabilities the capabilities
 * @returns the encoding, or null if it reports neither (then ask the user, or use what's known about that autopilot)
 */
export function encodingOf(capabilities: bigint): ParamEncoding | null {
  if ((capabilities & BigInt(MavProtocolCapability.PARAM_ENCODE_BYTEWISE)) !== 0n) {
    return ParamEncoding.Bytewise
  }

  return (capabilities & BigInt(MavProtocolCapability.PARAM_ENCODE_C_CAST)) === 0n ? null : ParamEncoding.CCast
}

/** A parameter's value with its type: an integer (UINT8 … INT64), or a real number (REAL32 or REAL64). */
export type TypedParamValue = { kind: 'Int', value: number, type: number } | { kind: 'Real', value: number, type: number }

/** Makes typed parameter values. */
export const TypedParamValue = {
  /**
   * An integer value.
   *
   * @param value the value
   * @param type its MAV_PARAM_TYPE
   * @returns the typed value
   */
  int: (value: number, type: number): TypedParamValue => ({ kind: 'Int', value, type }),
  /**
   * A real value.
   *
   * @param value the value
   * @param type its MAV_PARAM_TYPE
   * @returns the typed value
   */
  real: (value: number, type: number): TypedParamValue => ({ kind: 'Real', value, type }),
}

/** Why a value can't be put on the wire. */
export class ParamError extends Error {
  /**
   * An error.
   *
   * @param code `OUT_OF_RANGE`, `NOT_EXACT` (C-cast can't carry this integer exactly in a float), `UNSUPPORTED_TYPE`
   * (64-bit types need PARAM_EXT_*)
   * @param message what happened
   */
  constructor(readonly code: string, message: string) {
    super(message)
    this.name = 'ParamError'
  }
}

const BITS = new Map<number, number>([
  [MavParamType.UINT8, 8],
  [MavParamType.INT8, 8],
  [MavParamType.UINT16, 16],
  [MavParamType.INT16, 16],
  [MavParamType.UINT32, 32],
  [MavParamType.INT32, 32],
  [MavParamType.UINT64, 64],
  [MavParamType.INT64, 64],
])

const SIGNED = new Set([MavParamType.INT8, MavParamType.INT16, MavParamType.INT32, MavParamType.INT64])

/**
 * The bits of an integer type.
 *
 * @param type the MAV_PARAM_TYPE
 * @returns 8 … 64, or 0 for a type that isn't an integer
 */
function intBits(type: number): number {
  return BITS.get(type) ?? 0
}

/**
 * Whether a type is a real one.
 *
 * @param type the MAV_PARAM_TYPE
 * @returns true for REAL32 and REAL64
 */
function isReal(type: number): boolean {
  return type === MavParamType.REAL32 || type === MavParamType.REAL64
}

/**
 * The smallest and greatest value of an integer type (of 64-bit and unknown types: what a float's value can say).
 *
 * @param type the MAV_PARAM_TYPE
 * @returns the limits
 */
function limits(type: number): [number, number] {
  const bits = intBits(type)
  if (bits === 0 || bits === 64) {
    return [-9.0e15, 9.0e15]
  }

  return SIGNED.has(type) ? [-(2 ** (bits - 1)), 2 ** (bits - 1) - 1] : [0, 2 ** bits - 1]
}

/**
 * The float's 4 bytes as an unsigned integer.
 *
 * @param wire the float
 * @returns the bits
 */
function bitsOf(wire: number): number {
  const b = new Uint8Array(4)
  writeF32(b, 0, wire)

  return readUint(b, 0, 4)
}

/**
 * The integer in a bytewise-encoded float.
 *
 * @param wire the float
 * @param type the MAV_PARAM_TYPE (at most 32 bits)
 * @returns the integer
 */
function bytewiseInt(wire: number, type: number): number {
  const bits = intBits(type)
  const v = bitsOf(wire) % 2 ** bits

  return SIGNED.has(type) && v >= 2 ** (bits - 1) ? v - 2 ** bits : v
}

/**
 * `f` as an integer of `type`, never failing on what a link delivers: NaN is 0, and values outside the type's range
 * (which a correct autopilot never sends) are clamped to it.
 *
 * @param f the float's value
 * @param type the MAV_PARAM_TYPE
 * @returns the integer
 */
function castInt(f: number, type: number): number {
  if (Number.isNaN(f)) {
    return 0
  }
  const [lo, hi] = limits(type)

  return Math.trunc(Math.min(hi, Math.max(lo, f)))
}

/**
 * The value a PARAM_VALUE carries.
 *
 * @param wire its `param_value`
 * @param type its `param_type`
 * @param encoding how the autopilot encodes integers
 * @returns the value
 */
export function decodeParam(wire: number, type: number, encoding: ParamEncoding): TypedParamValue {
  if (isReal(type)) {
    return TypedParamValue.real(wire, type)
  }
  if (encoding === ParamEncoding.Bytewise && [8, 16, 32].includes(intBits(type))) {
    return TypedParamValue.int(bytewiseInt(wire, type), type)
  }

  // C-cast (and 64-bit types, which PARAM_VALUE can only carry as a float's value).
  return TypedParamValue.int(castInt(wire, type), type)
}

/**
 * Checks that `type` is an integer type PARAM_SET can carry.
 *
 * @param type the MAV_PARAM_TYPE
 */
function checkIntType(type: number): void {
  const bits = intBits(type)
  if (bits === 0) {
    throw new ParamError('UNSUPPORTED_TYPE', `MAV_PARAM_TYPE ${type} isn't an integer type`)
  }
  if (bits === 64) {
    throw new ParamError('UNSUPPORTED_TYPE', '64-bit parameters need PARAM_EXT_* (not supported yet)')
  }
}

/**
 * Checks that an integer can travel as `type`.
 *
 * @param v the integer
 * @param type the MAV_PARAM_TYPE
 */
function checkInt(v: number, type: number): void {
  checkIntType(type)
  const [lo, hi] = limits(type)
  if (!(Number.isInteger(v) && Math.min(Math.max(v, lo), hi) === v)) {
    throw new ParamError('OUT_OF_RANGE', `${v} doesn't fit ${MavParamType.nameOf(type) ?? 'the type'} (${lo} to ${hi})`)
  }
}

/**
 * The float an integer travels as.
 *
 * @param v the integer
 * @param type the MAV_PARAM_TYPE
 * @param encoding how the autopilot encodes integers
 * @returns the float
 */
function encodeInt(v: number, type: number, encoding: ParamEncoding): number {
  checkInt(v, type)

  if (encoding === ParamEncoding.Bytewise) {
    const b = new Uint8Array(4)
    writeUint(b, 0, intBits(type) / 8, v)

    return readF32(b, 0)
  }
  const f = Math.fround(v)
  if (f !== v) {
    throw new ParamError('NOT_EXACT', `${v} can't travel exactly as a float (C-cast encoding)`)
  }

  return f
}

/**
 * The float field for `value` (its type goes in `param_type`). A `ParamError` when it can't travel.
 *
 * @param value the value
 * @param encoding how the autopilot encodes integers
 * @returns the float
 */
export function encodeParam(value: TypedParamValue, encoding: ParamEncoding): number {
  return value.kind === 'Real' ? Math.fround(value.value) : encodeInt(value.value, value.type, encoding)
}

/**
 * Whether two values are the same parameter value (what a PARAM_SET's read-back is checked against). Reals compare as
 * the float that travelled.
 *
 * @param a one value
 * @param b the other
 * @returns true when the same
 */
export function sameParam(a: TypedParamValue, b: TypedParamValue): boolean {
  if (a.kind !== b.kind) {
    return false
  }

  return a.kind === 'Int' ? a.value === b.value : Math.fround(a.value) === Math.fround(b.value)
}

/**
 * The shortest text that reads back as the same float32.
 *
 * @param value the value
 * @returns the text
 */
function showFloat(value: number): string {
  const f = Math.fround(value)
  for (let digits = 1; digits < 17; digits++) {
    const text = String(Number(f.toPrecision(digits)))
    if (Math.fround(Number(text)) === f) {
      return text
    }
  }

  return String(f)
}

/**
 * The value as text (an integer, or the float's shortest form).
 *
 * @param v the value
 * @returns the text
 */
export function showParam(v: TypedParamValue): string {
  return v.kind === 'Int' ? `${v.value}` : showFloat(v.value)
}
