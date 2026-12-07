// What DroneCAN nodes say, and what they are asked, in CAN frames: just the few messages that list nodes and set their
// parameters. A transfer of more than seven bytes is in several frames, and begins with a CRC that is seeded with its type's
// signature.
import type { CanNode, CanParam } from '@flight-deck/contract'

/** This ground station's number on the bus: the one for tools. */
export const OWN_NODE = 127
/** The message every node says each second. */
const NODE_STATUS = 341

/** A request and its answer: its number, and its type's signature. */
export interface Service {
  /** Its number. */
  id: number
  /** The signature. */
  signature: bigint
}

/** The requests that are made. */
export const SERVICES = {
  info: { id: 1, signature: 0xee468a8121c46a9en },
  restart: { id: 5, signature: 0x569e05394a3017f0n },
  save: { id: 10, signature: 0x3b131ac5eb69d2cdn },
  param: { id: 11, signature: 0xa7b622f939d1a4d5n },
  update: { id: 40, signature: 0xb7d725df72724126n },
  read: { id: 48, signature: 0x8dcdca939f33f678n },
} as const

/** A CAN frame: its number and its bytes. */
export interface Frame {
  /** The number (29 bits). */
  id: number
  /** The bytes. */
  data: Uint8Array
}

/** A whole transfer. */
export interface Transfer {
  /** What it is: a node's status, an answer, or a request. */
  kind: 'status' | 'answer' | 'request'
  /** Who says it. */
  source: number
  /** The number of the request it is or answers (0 for a status). */
  service: number
  /** Which of the requests. */
  transfer: number
  /** What it says. */
  payload: Uint8Array
}

/**
 * A transfer's CRC.
 *
 * @param signature its type's signature
 * @param payload what it says
 * @returns the CRC (CRC-16-CCITT-FALSE)
 */
export function transferCrc(signature: bigint, payload: Uint8Array): number {
  const seed = new DataView(new ArrayBuffer(8))
  seed.setBigUint64(0, signature, true)
  let crc = 0xffff

  for (const byte of [...new Uint8Array(seed.buffer), ...payload]) {
    crc ^= byte << 8

    for (let i = 0; i < 8; i++) {
      crc = ((crc << 1) ^ ((crc & 0x8000) === 0 ? 0 : 0x1021)) & 0xffff
    }
  }

  return crc
}

/**
 * The frames of a transfer.
 *
 * @param id the frames' number
 * @param signature the type's signature
 * @param transfer which transfer it is (0 to 31)
 * @param payload what it says
 * @returns the frames
 */
export function framesOf(id: number, signature: bigint, transfer: number, payload: Uint8Array): Frame[] {
  if (payload.length <= 7) {
    return [{ id, data: Uint8Array.from([...payload, 0xc0 | transfer]) }]
  }
  const crc = transferCrc(signature, payload)
  const bytes = [crc & 255, crc >> 8, ...payload]
  const count = Math.ceil(bytes.length / 7)

  return Array.from({ length: count }, (_, i) => {
    const ends = (i === 0 ? 0x80 : 0) | (i === count - 1 ? 0x40 : 0)
    const tail = ends | ((i & 1) << 5) | transfer

    return { id, data: Uint8Array.from([...bytes.slice(i * 7, i * 7 + 7), tail]) }
  })
}

/**
 * The frames of a request.
 *
 * @param node who is asked
 * @param service what
 * @param transfer which of the requests it is (0 to 31)
 * @param payload what it says
 * @returns the frames
 */
export function requestFrames(node: number, service: Service, transfer: number, payload: Uint8Array): Frame[] {
  const id = (30 << 24) | (service.id << 16) | 0x8000 | (node << 8) | 0x80 | OWN_NODE

  return framesOf(id, service.signature, transfer, payload)
}

/**
 * The frames of an answer.
 *
 * @param request the request
 * @param service what it asks
 * @param payload the answer
 * @returns the frames
 */
export function answerFrames(request: Transfer, service: Service, payload: Uint8Array): Frame[] {
  const id = (30 << 24) | (service.id << 16) | (request.source << 8) | 0x80 | OWN_NODE

  return framesOf(id, service.signature, request.transfer, payload)
}

/** A transfer that is coming in. */
interface Coming {
  transfer: number
  toggle: number
  bytes: number[]
}

/**
 * Whether a frame is the next of a transfer.
 *
 * @param now the transfer
 * @param tail the frame's last byte
 * @returns true when it is
 */
function goesOn(now: Coming | undefined, tail: number): now is Coming {
  return now !== undefined && ((now.toggle << 5) | now.transfer) === (tail & 63)
}

/**
 * Begins a transfer.
 *
 * @param tail the last byte of its first frame
 * @returns the transfer
 */
function begun(tail: number): Coming {
  return { transfer: tail & 31, toggle: 0, bytes: [] }
}

/**
 * What a frame belongs to.
 *
 * @param id the frame's number
 * @returns what, or null for what is not followed
 */
function headOf(id: number): Pick<Transfer, 'kind' | 'source' | 'service'> | null {
  const source = id & 0x7f

  // For this ground station: the bit of a service, and its own number; another bit tells a request from an answer.
  if ((id & 0x7fff) === ((OWN_NODE << 8) | 0x80 | source)) {
    return { kind: (id & 0x8000) === 0 ? 'answer' : 'request', source, service: (id >> 16) & 0xff }
  }

  return (id & 0xffff80) === NODE_STATUS << 8 ? { kind: 'status', source, service: 0 } : null
}

/**
 * What a transfer of several frames says, its CRC checked.
 *
 * @param service the request it answers
 * @param bytes its bytes, the CRC first
 * @returns what it says, or null when the CRC is wrong
 */
function checked(service: number, bytes: number[]): Uint8Array | null {
  const known = Object.values(SERVICES).find(s => s.id === service)
  const payload = Uint8Array.from(bytes.slice(2))
  if (known === undefined) {
    return null
  }
  const crc = transferCrc(known.signature, payload)

  return bytes[0] === (crc & 255) && bytes[1] === crc >> 8 ? payload : null
}

/** Puts the transfers together. */
export class Assembler {
  private readonly coming = new Map<number, Coming>()

  /**
   * Takes a frame.
   *
   * @param frame the frame
   * @returns the transfer it ends, or null
   */
  add(frame: Frame): Transfer | null {
    const head = headOf(frame.id)
    const tail = frame.data.at(-1)
    if (head === null || tail === undefined) {
      return null
    }
    const payload = this.whole(head.service, frame, tail)

    return payload === null ? null : { ...head, transfer: tail & 31, payload }
  }

  /**
   * What a transfer says, once its last frame came.
   *
   * @param service the request it answers
   * @param frame the frame
   * @param tail its last byte
   * @returns what it says, or null before that, and when its CRC is wrong
   */
  private whole(service: number, frame: Frame, tail: number): Uint8Array | null {
    const bytes = this.join(frame.id, tail, [...frame.data.subarray(0, -1)])
    if (bytes === null) {
      return null
    }

    return (tail & 0x80) === 0 ? checked(service, bytes) : Uint8Array.from(bytes)
  }

  /**
   * Joins a frame to the ones before it.
   *
   * @param id the frame's number
   * @param tail its last byte
   * @param bytes the bytes before that
   * @returns all the bytes once the last frame came, else null
   */
  private join(id: number, tail: number, bytes: number[]): number[] | null {
    const now = (tail & 0x80) === 0 ? this.coming.get(id) : begun(tail)
    if (!goesOn(now, tail)) {
      this.coming.delete(id)

      return null
    }
    now.bytes.push(...bytes)
    now.toggle ^= 1
    this.coming.set(id, now)

    return (tail & 0x40) === 0 ? null : now.bytes
  }
}

/**
 * A node's status.
 *
 * @param payload what it said
 * @returns the status, or null for one too short
 */
export function statusOf(payload: Uint8Array): Pick<CanNode, 'uptime' | 'health' | 'mode'> | null {
  if (payload.length < 7) {
    return null
  }
  const view = new DataView(payload.buffer, payload.byteOffset)
  const state = view.getUint8(4)

  return { uptime: view.getUint32(0, true), health: state >> 6, mode: (state >> 3) & 7 }
}

/**
 * What a node is.
 *
 * @param payload what it said
 * @returns its name and versions, or null for an answer too short
 */
export function infoOf(payload: Uint8Array): Pick<CanNode, 'name' | 'software' | 'hardware'> | null {
  if (payload.length < 41) {
    return null
  }
  const name = payload.subarray(41 + (payload[40] ?? 0))

  return {
    name: new TextDecoder().decode(name), software: `${payload[7]}.${payload[8]}`, hardware: `${payload[22]}.${payload[23]}`,
  }
}

/** The kinds of values, in the order of their tags. */
const KINDS = ['none', 'int', 'real', 'bool', 'text'] as const

/** How a kind's value is read from where it begins: its length, and the value. */
const READERS: Readonly<Record<CanParam['kind'], (view: DataView) => CanParam['value']>> = {
  none: () => 0,
  int: view => Number(view.getBigInt64(0, true)),
  real: view => view.getFloat32(0, true),
  bool: view => view.getUint8(0),
  text: view => new TextDecoder().decode(new Uint8Array(view.buffer, view.byteOffset + 1, view.getUint8(0))),
}

/** The bytes of a kind's value, without a text's letters. */
const SIZES: Readonly<Record<CanParam['kind'], number>> = { none: 0, int: 8, real: 4, bool: 1, text: 1 }

/**
 * The kind a tag says.
 *
 * @param tag the byte with the tag
 * @param bits the tag's bits
 * @returns the kind
 */
function kindOf(tag: number | undefined, bits: number): CanParam['kind'] {
  const kind = KINDS[(tag ?? 0) & ((1 << bits) - 1)]
  if (kind === undefined) {
    throw new RangeError('no such kind of value')
  }

  return kind
}

/**
 * Where a value ends.
 *
 * @param payload the bytes
 * @param at where its tag is
 * @param bits the tag's bits
 * @returns where the next begins
 */
function after(payload: Uint8Array, at: number, bits: number): number {
  const kind = kindOf(payload[at], bits)

  return at + 1 + SIZES[kind] + (kind === 'text' ? payload[at + 1] ?? 0 : 0)
}

/**
 * The parameter in an answer that makes sense.
 *
 * @param payload the answer
 * @returns the parameter, or null when there is none
 */
function readParam(payload: Uint8Array): CanParam | null {
  const kind = kindOf(payload[0], 3)
  const value = READERS[kind](new DataView(payload.buffer, payload.byteOffset + 1, payload.length - 1))
  // The value; then the default, the most and the least, which are not shown; then the name.
  const name = new TextDecoder().decode(payload.subarray([3, 3, 2, 2].reduce((at, bits) => after(payload, at, bits), 0)))

  return name === '' || kind === 'none' ? null : { name, kind, value }
}

/**
 * The parameter in an answer.
 *
 * @param payload the answer
 * @returns the parameter, or null when there is none (or the answer makes no sense)
 */
export function paramOf(payload: Uint8Array): CanParam | null {
  try {
    return readParam(payload)
  } catch (error) {
    if (error instanceof RangeError) {
      return null
    }
    throw error
  }
}

/**
 * The request for a parameter by its place.
 *
 * @param index the place
 * @returns the request
 */
export function readRequest(index: number): Uint8Array {
  return Uint8Array.from([index & 255, (index >> 8) << 3])
}

/** How a kind's value is written. */
const WRITERS: Readonly<Record<CanParam['kind'], (value: CanParam['value']) => Uint8Array>> = {
  none: () => new Uint8Array(0),
  int: value => new Uint8Array(new BigInt64Array([BigInt(Math.trunc(Number(value)))]).buffer),
  real: value => new Uint8Array(new Float32Array([Number(value)]).buffer),
  bool: value => Uint8Array.of(Number(value) === 0 ? 0 : 1),
  text: value => {
    const letters = new TextEncoder().encode(String(value))

    return Uint8Array.from([letters.length, ...letters])
  },
}

/**
 * The request that sets a parameter.
 *
 * @param param the parameter
 * @returns the request
 */
export function writeRequest(param: CanParam): Uint8Array {
  const name = new TextEncoder().encode(param.name)

  return Uint8Array.from([0, KINDS.indexOf(param.kind), ...WRITERS[param.kind](param.value), ...name])
}

/** The request to keep the parameters. */
export const SAVE_REQUEST = new Uint8Array(7)

/** The request to restart, with the number that shows it is meant. */
export const RESTART_REQUEST = Uint8Array.from([0x1e, 0x1b, 0x55, 0xce, 0xac])
