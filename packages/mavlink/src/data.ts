// The base types every generated dialect builds on (mavlink-mappings' lib/mavlink.ts).

/** A field of a message, as laid out on the wire: `mavlink-mappings`' `MavLinkPacketField`. */
export interface MavLinkPacketField {
  /** The original name, from the XML (`custom_mode`). */
  readonly source: string
  /** The name in TypeScript (`customMode`). */
  readonly name: string
  /** Where it starts in the payload. */
  readonly offset: number
  /** Whether it's an extension field (MAVLink 2 only, after the base fields). */
  readonly extension: boolean
  /** The size of the field, or of one element for an array field. */
  readonly size: number
  /** The wire type (`uint32_t`, `char[]`, …). */
  readonly type: string
  /** The units, if any. */
  readonly units: string
  /** The number of elements of an array field, 0 otherwise. */
  readonly length: number
}

/** What a message class is, as the generator describes it. */
export interface MessageSpec {
  /** The message id. */
  readonly id: number
  /** The name from the XML (`HEARTBEAT`). */
  readonly name: string
  /** The payload's length with every field, extensions included. */
  readonly payloadLength: number
  /** The payload's length without extensions: all a MAVLink 1 frame carries. */
  readonly basePayloadLength: number
  /** CRC-extra. */
  readonly magic: number
  /** The fields in wire order. */
  readonly fields: readonly MavLinkPacketField[]
}

/** What a message class is, without an instance: what a registry maps an id to. */
export class MessageInfo implements MessageSpec {
  readonly id: number
  readonly name: string
  readonly payloadLength: number
  readonly basePayloadLength: number
  readonly magic: number
  readonly fields: readonly MavLinkPacketField[]

  /**
   * A message class.
   *
   * @param spec what it is
   * @param decoder makes the message from a payload
   */
  constructor(spec: MessageSpec, private readonly decoder: (payload: Uint8Array) => MavLinkData) {
    this.id = spec.id
    this.name = spec.name
    this.payloadLength = spec.payloadLength
    this.basePayloadLength = spec.basePayloadLength
    this.magic = spec.magic
    this.fields = spec.fields
  }

  /**
   * A message from `payload` (shorter payloads read as zeros past their end).
   *
   * @param payload the payload
   * @returns the message
   */
  decode(payload: Uint8Array): MavLinkData {
    return this.decoder(payload)
  }
}

/** A message: every generated message class extends it. */
export abstract class MavLinkData {
  /** The message's class, as a registry has it. */
  abstract info(): MessageInfo

  /**
   * Writes all `info().payloadLength` bytes of the payload at `at` (zeros included: truncating is the protocol's job).
   *
   * @param into the buffer
   * @param at where
   */
  abstract encode(into: Uint8Array, at: number): void
}

/** Message classes by id: one dialect's, or several merged (later ones win). */
export class Registry {
  private readonly byId = new Map<number, MessageInfo>()

  /**
   * A registry of these dialects.
   *
   * @param dialects the dialects' registries, in order
   */
  constructor(dialects: Map<number, MessageInfo>[] = []) {
    for (const d of dialects) {
      this.add(d)
    }
  }

  /**
   * Adds (or replaces) a dialect's messages.
   *
   * @param dialect the dialect's registry
   */
  add(dialect: Map<number, MessageInfo>): void {
    for (const [id, info] of dialect) {
      this.byId.set(id, info)
    }
  }

  /**
   * The message class of `id`.
   *
   * @param id the message id
   * @returns the class, or null when unknown
   */
  get(id: number): MessageInfo | null {
    return this.byId.get(id) ?? null
  }

  /**
   * CRC-extra by message id, for a splitter that should accept exactly this registry's messages.
   *
   * @returns the table
   */
  magicNumbers(): Map<number, number> {
    return new Map([...this.byId].map(([id, info]) => [id, info.magic]))
  }

  /**
   * CRC-extra of message `id`.
   *
   * @param id the message id
   * @returns CRC-extra, or null for a message this registry doesn't know
   */
  magic(id: number): number | null {
    return this.byId.get(id)?.magic ?? null
  }
}
