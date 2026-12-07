// What DroneCAN's messages say, by their definitions (dsdl.json: those of github.com/dronecan/DSDL, MIT, without comments and
// constants). Only what is broadcast is read, not requests and answers. Pure.
import DEFINITIONS from './dsdl.json'

/** Something a message says. */
export type DsdlValue = number | string | DsdlValue[] | { [name: string]: DsdlValue }

/** A definition. */
interface Definition { id?: number, lines: string[] }

/** A field of one. */
interface Field {
  /** Its type. */
  type: string
  /** Its name; empty for a gap. */
  name: string
  /** For a list, how many it has at most. */
  most: number | null
  /** Whether a list may have fewer. */
  open: boolean
}

/** The definitions, by name. */
const TYPES = new Map(Object.entries(DEFINITIONS as Record<string, Definition>))

/** The names of the messages that are broadcast, by number. */
const NAMES = new Map([...TYPES].flatMap(([name, { id, lines }]) => (
  id === undefined || lines.includes('---') ? [] : [[id, name] as const]
)))

/** A field: its type, its list's size, its name. */
const FIELD = /^(?:(?:saturated|truncated) )?(?<type>[\w.]+)(?:\[(?<bound><?=?)(?<size>\d+)\])?(?: (?<name>\w+))?$/u

/** A type that is a number. */
const NUMBER = /^(?<kind>bool|u?int|float|void)(?<bits>\d*)$/u

/**
 * How many a list has at most.
 *
 * @param bound what is before the number: `<`, `<=` or nothing
 * @param size the number; undefined for what is no list
 * @returns how many; null for what is no list
 */
function mostOf(bound: string, size: string | undefined): number | null {
  return size === undefined ? null : Number(size) - Number(bound === '<')
}

/**
 * A field.
 *
 * @param line its line
 * @returns the field, in a list; none for a line that is no field
 */
function fieldOf(line: string): Field[] {
  const found = FIELD.exec(line)
  if (found === null) {
    return []
  }
  const { type, bound = '', size, name = '' } = found.groups!

  return [{ type: type!, name, most: mostOf(bound, size), open: bound !== '' }]
}

/** The fields of the types that were read, by name. */
const FIELDS = new Map([...TYPES].map(([name, { lines }]) => [name, lines.flatMap(line => fieldOf(line))]))

/** The types of which a message has one field. */
const UNIONS = new Set([...TYPES].filter(([, { lines }]) => lines.includes('@union')).map(([name]) => name))

/** A message's bits. */
class Bits {
  /** Where it is. */
  private at = 0

  /**
   * The bits.
   *
   * @param bytes the message
   */
  constructor(private readonly bytes: Uint8Array) {}

  /**
   * How many are left.
   *
   * @returns that
   */
  left(): number {
    return this.bytes.length * 8 - this.at
  }

  /**
   * Takes bits; throws a RangeError when there are not so many.
   *
   * @param count how many, at most 64
   * @returns them as a number: the bytes from the lowest up, the bits of each from the highest down
   */
  take(count: number): bigint {
    if (count > this.left()) {
      throw new RangeError('the message is too short')
    }
    let value = 0n

    for (let done = 0; done < count; done += 8) {
      value |= BigInt(this.part(Math.min(8, count - done))) << BigInt(done)
    }

    return value
  }

  /**
   * Takes at most a byte.
   *
   * @param count how many bits
   * @returns them
   */
  private part(count: number): number {
    const i = this.at >> 3
    const two = (this.bytes[i]! << 8) | (this.bytes[i + 1] ?? 0)
    const shifted = (two >> (16 - (this.at & 7) - count)) & ((1 << count) - 1)
    this.at += count

    return shifted
  }
}

/**
 * A number of half precision.
 *
 * @param bits its bits
 * @returns the number
 */
export function half(bits: number): number {
  const [sign, exponent, fraction] = [1 - ((bits >> 15) & 1) * 2, (bits >> 10) & 31, bits & 1023]
  if (exponent === 31) {
    return fraction === 0 ? sign * Infinity : NaN
  }

  return sign * (exponent === 0 ? fraction * 2 ** -24 : (1024 + fraction) * 2 ** (exponent - 25))
}

/** How numbers are made of their bits. */
const NUMBERS: Readonly<Record<string, (bits: bigint, size: number) => number>> = {
  bool: bits => Number(bits),
  uint: bits => Number(bits),
  int: (bits, size) => Number(BigInt.asIntN(size, bits)),
  float: (bits, size) => {
    const view = new DataView(new ArrayBuffer(8))
    view.setBigUint64(0, bits)
    const read: Record<number, () => number> = { 16: () => half(Number(bits)), 32: () => view.getFloat32(4) }

    return (read[size] ?? (() => view.getFloat64(0)))()
  },
  void: () => 0,
}

/**
 * The bits that count up to a number.
 *
 * @param most the number
 * @returns how many
 */
function bitsFor(most: number): number {
  return Math.ceil(Math.log2(most + 1))
}

/** The bits a type with fields is taken to have at least. */
const COMPOUND = 8

/**
 * The fewest bits a type takes: what a list of it that ends a message is measured by.
 *
 * @param type the type
 * @returns the bits (8 for one that has fields)
 */
function sizeOf(type: string): number {
  const { bits = String(COMPOUND) } = { ...NUMBER.exec(type)?.groups }

  return Number(bits || 1)
}

/**
 * The name of a type, as another names it.
 *
 * @param type the name there
 * @param within the other
 * @returns its whole name
 */
function wholeName(type: string, within: string): string {
  return type.includes('.') ? type : `${within.slice(0, within.lastIndexOf('.'))}.${type}`
}

/**
 * A list's text.
 *
 * @param field the list
 * @param values what is in it
 * @returns the text, or null when it is none
 */
function textOf(field: Field, values: DsdlValue[]): string | null {
  const letters = values.filter(v => typeof v === 'number' && v >= 32 && v < 127) as number[]

  return field.type === 'uint8' && values.length > 0 && letters.length === values.length ? String.fromCodePoint(...letters) : null
}

/** Reads a message. */
class Reader {
  /**
   * A reader.
   *
   * @param bits the message's bits
   */
  constructor(private readonly bits: Bits) {}

  /**
   * Reads what is not a list.
   *
   * @param type its type
   * @param within the type it is in
   * @param last whether the message ends with it
   * @returns it
   */
  private one(type: string, within: string, last: boolean): DsdlValue {
    const { kind, bits } = { ...NUMBER.exec(type)?.groups }
    if (kind === undefined) {
      return this.whole(wholeName(type, within), last)
    }
    const size = Number(bits || 1)

    return NUMBERS[kind]!(this.bits.take(size), size)
  }

  /**
   * How many a list has that does not end the message.
   *
   * @param field the list
   * @returns how many
   */
  private count(field: Field): number {
    return field.open ? Number(this.bits.take(bitsFor(field.most!))) : field.most!
  }

  /**
   * Reads a list.
   *
   * @param field the list
   * @param within the type it is in
   * @param last whether the message ends with it: then how many there are is not said
   * @returns it, as a text when it is one
   */
  private list(field: Field, within: string, last: boolean): DsdlValue {
    const size = sizeOf(field.type)
    const tail = [last, field.open, size >= 8].every(Boolean)
    const values: DsdlValue[] = []
    const count = tail ? 0 : this.count(field)
    const goesOn = (): boolean => (tail ? this.bits.left() >= size : values.length < count)
    while (goesOn()) {
      values.push(this.one(field.type, within, false))
    }

    return textOf(field, values) ?? values
  }

  /**
   * Reads a field.
   *
   * @param field the field
   * @param within the type it is in
   * @param last whether the message ends with it
   * @returns it
   */
  private field(field: Field, within: string, last: boolean): DsdlValue {
    return field.most === null ? this.one(field.type, within, last) : this.list(field, within, last)
  }

  /**
   * Reads a type that has fields.
   *
   * @param name its name
   * @param last whether the message ends with it
   * @returns the fields
   */
  whole(name: string, last: boolean): DsdlValue {
    const all = FIELDS.get(name) ?? []
    const chosen = UNIONS.has(name) ? [all[Number(this.bits.take(bitsFor(all.length - 1)))]!] : all
    const read = chosen.map((field, i) => [field.name, this.field(field, name, last && i === chosen.length - 1)] as const)

    return Object.fromEntries(read.filter(([own]) => own !== ''))
  }
}

/**
 * The name of a message.
 *
 * @param id its number
 * @returns the name, or null when it is not known
 */
export function messageName(id: number): string | null {
  return NAMES.get(id) ?? null
}

/**
 * What a message says.
 *
 * @param id its number
 * @param payload its bytes
 * @returns what it says, or null when it is not known, or too short
 */
export function readMessage(id: number, payload: Uint8Array): DsdlValue | null {
  const name = messageName(id)
  if (name === null) {
    return null
  }

  try {
    return new Reader(new Bits(payload)).whole(name, true)
  } catch (error) {
    if (error instanceof RangeError) {
      return null
    }
    throw error
  }
}

/**
 * What a message says, as lines: the names of what is within others joined by points.
 *
 * @param value what it says
 * @param name the name so far
 * @returns the lines, as names and texts
 */
export function linesOf(value: DsdlValue, name = ''): [string, string][] {
  if (typeof value === 'object') {
    return Object.entries(value).flatMap(([own, v]) => linesOf(v, name === '' ? own : `${name}.${own}`))
  }

  return [[name, typeof value === 'number' ? String(Number(value.toPrecision(7))) : value]]
}
