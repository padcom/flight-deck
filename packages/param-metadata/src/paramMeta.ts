// What is known of a parameter (`ParamMeta`) and the helpers both readers of a definition file share (metadata.ts for JSON,
// metadataXml.ts for XML): numbers and flags as ArduPilot writes them, who a parameter is for, its descriptions, its group.

/** What is known of one parameter. Every field is optional: a file says what it says, and nothing is made up. */
export interface ParamMeta {
  /** What the parameter is, in a few words. */
  description?: string
  /** The full explanation. */
  longDescription?: string
  /** The unit the stored value is in, as ArduPilot names it ("cm", "cdeg", "Hz"); see units.ts for how it is shown. */
  units?: string
  /** The lowest usual value, in the stored unit. */
  min?: number
  /** The highest usual value, in the stored unit. */
  max?: number
  /** The step a value moves by. */
  increment?: number
  /** Allowed values and their names. */
  values?: Record<string, string>
  /** The bits of a bitmask and their names, by bit number. */
  bits?: Record<string, string>
  /** Whether a new value only takes effect after the vehicle is restarted. */
  rebootRequired?: boolean
  /** The vehicle sets it itself (a counter, a device id): nobody is to write it (ArduPilot's `ReadOnly`). */
  readOnly?: boolean
  /** It changes on its own while the vehicle runs (ArduPilot's `Volatile`). */
  volatile?: boolean
  /** Who it is for: `standard` is what everybody sets, `advanced` is what only an expert touches (ArduPilot's `User`). */
  user?: 'standard' | 'advanced'
  /**
   * The group ArduPilot's definitions have it in: the library (`BATT_`, `INS_HNTCH_`, `SERIAL`) or the vehicle's own parameters
   * (`ArduCopter`), as the file writes it. Our own format may give one too.
   */
  group?: string
}

/** The metadata of a vehicle: what is known of each parameter, by name. */
export type Metadata = Map<string, ParamMeta>

/** An object whose optional fields may also be given as undefined. */
export type Loose<T> = { [K in keyof T]?: T[K] | undefined }

/**
 * An object without the fields that have no value (with exactOptionalPropertyTypes a field is there with a value, or not there).
 *
 * @param fields the fields, some of them undefined
 * @returns the fields that have a value
 */
export function compact<T extends object = ParamMeta>(fields: Loose<T>): T {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as T
}

/**
 * The number some text is.
 *
 * @param text the text
 * @returns the number (NaN when it is not one), or undefined when the text is empty
 */
const numberInText = (text: string): number | undefined => (text.trim() === '' ? undefined : Number(text))

/**
 * A number, written as a number or as text (ArduPilot writes them as text).
 *
 * @param value anything
 * @returns the number, or undefined when it is not a finite one
 */
export function numberOf(value: unknown): number | undefined {
  const number = typeof value === 'string' ? numberInText(value) : value

  return typeof number === 'number' && Number.isFinite(number) ? number : undefined
}

/**
 * Who a parameter is for.
 *
 * @param value anything (ArduPilot writes "Standard" or "Advanced")
 * @returns `standard` or `advanced`, whatever the case, and undefined for anything else
 */
export function userOf(value: unknown): ParamMeta['user'] {
  const text = typeof value === 'string' ? value.trim().toLowerCase() : ''

  return text === 'standard' || text === 'advanced' ? text : undefined
}

/** The two descriptions of a parameter. */
type Descriptions = Pick<ParamMeta, 'description' | 'longDescription'>

/**
 * The short and the long description, from a name and a text: the name is the short one when there is one, else the text is.
 *
 * @param name the display (human) name, if any
 * @param text the description (documentation), if any
 * @returns the descriptions
 */
export function descriptions(name: string | undefined, text: string | undefined): Loose<Descriptions> {
  return name === undefined ? { description: text } : { description: name, longDescription: text }
}

/**
 * A flag of an ArduPilot definition: written as the text "True" (or "False"), around which a file may have spaces.
 *
 * @param value what the file has
 * @returns whether it is set, or undefined when the file does not say
 */
export function flagOf(value: unknown): boolean | undefined {
  if (value === undefined) {
    return undefined
  }

  return value === true || (typeof value === 'string' && value.trim() === 'True')
}

/**
 * A parameter with the group the file has it in.
 *
 * @param meta what is known of it
 * @param group the group's name, as the file writes it (none when it is empty)
 * @returns the same, with the group
 */
export function withGroup(meta: ParamMeta, group: string | null | undefined): ParamMeta {
  return group ? { ...meta, group } : meta
}
