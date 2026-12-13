// Optional parameter metadata: descriptions, units, ranges, named values and bits, loaded from a file. Nothing is invented:
// without metadata a parameter is only its wire type, and edits are checked against that type alone. With metadata, edits
// are also checked against its range and values.
//
// Three kinds of file are read:
//
// 1. Our own format (JSON, version 1; every field of a parameter is optional):
//   { "format": "flight-deck/param-metadata", "version": 1,
//     "params": { "RTL_ALT": { "description": "…", "longDescription": "…", "units": "cm", "min": 200, "max": 300000,
//                              "increment": 1, "rebootRequired": false },
//                 "FENCE_ENABLE": { "values": { "0": "Disabled", "1": "Enabled" } },
//                 "ARMING_CHECK": { "bits": { "0": "All", "1": "Barometer" } } } }
//
// 2. ArduPilot's own definitions, `apm.pdef.json` (what Tools/autotest/param_metadata/jsonemit.py writes, and what the
//    ArduPilot site serves per vehicle): { "json": { "version": 0 }, "<group>": { "<NAME>": { "displayName": "…",
//    "description": "…", "Range": { "low": "0", "high": "10" }, "Units": "cm", "Increment": "1", "Values": { "0": "…" },
//    "Bitmask": { "0": "…" }, "RebootRequired": "True", … } } }. Only what is used is kept (the whole file is several
//    megabytes). The display name is the short description, ArduPilot's description is the long one; when a name is in more
//    than one group the first is kept.
//
// 3. ArduPilot's definitions of a released version, `apm.pdef.xml` (metadataXml.ts): what the download of the vehicle's metadata
//    gives, as the server has no JSON of a released version.
//
// Nothing here says anything in words: why a file is not metadata, and why a value is not usual, are codes with their details
// (`MetadataProblem`, `MetaWarning`); the interface puts them in words (ui-forms has the English).

import { rounded } from '@flight-deck/numbers'
import { isPdefXml, parsePdefXml } from './metadataXml'
import { type Metadata, type ParamMeta, compact, descriptions, flagOf, numberOf, userOf, withGroup } from './paramMeta'

export {
  type Loose,
  type Metadata,
  type ParamMeta,
  compact,
  descriptions,
  flagOf,
  numberOf,
  userOf,
  withGroup,
} from './paramMeta'

/** The `format` of our own metadata files. */
export const METADATA_FORMAT = 'flight-deck/param-metadata'

/**
 * Why a text is not metadata: not JSON, an XML file that is not ArduPilot's, JSON of another kind, our own format in a version
 * this package does not read, or a file that describes no parameter (so that an empty file does not replace what is loaded).
 */
export type MetadataProblem = { code: 'notJson' | 'xml' | 'notMetadata' | 'noParameters' | 'noParams' } | VersionProblem

/** Our own format in a version this package does not read. */
export interface VersionProblem {
  /** Which problem. */
  code: 'metadataVersion'
  /** The version the file claims, safe to show (cut short, without control characters). */
  version: string
}

/** Why a value is not what the metadata says is usual: not one of its named values, or outside its range. */
export type MetaWarning = ValuesWarning | RangeWarning

/** A value that is not one of the named values. */
export interface ValuesWarning {
  /** Which warning. */
  code: 'values'
  /** The named values, in the file's order. */
  allowed: { value: string, name: string }[]
}

/** A value outside the range. */
export interface RangeWarning {
  /** Which warning. */
  code: 'range'
  /** The lowest, if known (in the stored unit). */
  min?: number
  /** The highest, if known. */
  max?: number
  /** Their unit, as the metadata names it. */
  units?: string
}

type Raw = Record<string, unknown>

/**
 * A plain object.
 *
 * @param value anything
 * @returns it as an object, or undefined for anything else (arrays and null included)
 */
function objectOf(value: unknown): Raw | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Raw : undefined
}

/**
 * A text.
 *
 * @param value anything
 * @returns it when it is a non-empty string
 */
function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined
}

/**
 * Names by code (values, bits).
 *
 * @param value anything
 * @returns the entries whose name is a text, or undefined when there are none
 */
function namesOf(value: unknown): Record<string, string> | undefined {
  const entries = Object.entries(objectOf(value) ?? {}).filter(([, name]) => typeof name === 'string')

  return entries.length > 0 ? Object.fromEntries(entries) as Record<string, string> : undefined
}

/**
 * One parameter of our own format.
 *
 * @param raw what the file has
 * @returns what is known of it
 */
function ownParam(raw: Raw): ParamMeta {
  return compact({
    description: textOf(raw.description),
    longDescription: textOf(raw.longDescription),
    units: textOf(raw.units),
    min: numberOf(raw.min),
    max: numberOf(raw.max),
    increment: numberOf(raw.increment),
    values: namesOf(raw.values),
    bits: namesOf(raw.bits),
    rebootRequired: typeof raw.rebootRequired === 'boolean' ? raw.rebootRequired : undefined,
    readOnly: typeof raw.readOnly === 'boolean' ? raw.readOnly : undefined,
    volatile: typeof raw.volatile === 'boolean' ? raw.volatile : undefined,
    user: userOf(raw.user),
    group: textOf(raw.group),
  })
}

/**
 * An object with its keys in lower case.
 *
 * @param raw the object
 * @returns the same members by lower-case key
 */
function lowerKeys(raw: Raw): Raw {
  return Object.fromEntries(Object.entries(raw).map(([key, value]) => [key.toLowerCase(), value]))
}

/**
 * One parameter of an ArduPilot definition file.
 *
 * @param raw what the file has
 * @returns what is known of it
 */
function ardupilotParam(raw: Raw): ParamMeta {
  // The keys are in the case the generator wrote them (jsonemit.py dumps each parameter's own attributes: `DisplayName`,
  // `Description`, `Range`, `Units`, ...; the lower-case `displayName` and `description` it builds are never used), so they
  // are read without regard to case.
  const field = lowerKeys(raw)
  const range = objectOf(field.range) ?? {}

  return compact({
    ...descriptions(textOf(field.displayname), textOf(field.description)),
    units: textOf(field.units),
    min: numberOf(range.low),
    max: numberOf(range.high),
    increment: numberOf(field.increment),
    values: namesOf(field.values),
    bits: namesOf(field.bitmask),
    rebootRequired: flagOf(field.rebootrequired),
    readOnly: flagOf(field.readonly),
    volatile: flagOf(field.volatile),
    user: userOf(field.user),
  })
}

/**
 * The parameters of our own format.
 *
 * @param params the file's `params`
 * @returns the metadata by parameter name
 */
function fromOwn(params: Raw): Metadata {
  const out: Metadata = new Map()
  for (const [id, raw] of Object.entries(params)) {
    out.set(id, ownParam(objectOf(raw) ?? {}))
  }

  return out
}

/**
 * Keeps the parameters of one group of an ArduPilot definition file, but not a name that is kept already.
 *
 * @param out the metadata so far
 * @param group the group's name
 * @param params its parameters
 */
function keepGroup(out: Metadata, group: string, params: Raw): void {
  for (const [id, raw] of Object.entries(params)) {
    const param = objectOf(raw)
    if (param && !out.has(id)) {
      out.set(id, withGroup(ardupilotParam(param), group))
    }
  }
}

/**
 * The parameters of an ArduPilot definition file: one object of parameters for each vehicle and library.
 *
 * @param file the whole file
 * @returns the metadata by parameter name (the first group that has a name keeps it)
 */
function fromArduPilot(file: Raw): Metadata {
  const out: Metadata = new Map()
  for (const [group, params] of Object.entries(file).filter(([name]) => name !== 'json')) {
    keepGroup(out, group, objectOf(params) ?? {})
  }

  return out
}

/** The most characters of a value a file gave that are put in a message. */
const SHOWN_CHARS = 40

/**
 * A value a file gave, as it may be put in a message: control characters are left out and it is cut at 40 characters.
 *
 * @param value what the file holds
 * @returns text that is safe to show
 */
function shown(value: unknown): string {
  const text = String(value).replace(/\p{Cc}/gu, ' ')

  return text.length > SHOWN_CHARS ? `${text.slice(0, SHOWN_CHARS)}…` : text
}

/**
 * Metadata that has something in it.
 *
 * @param metadata what a file gave
 * @returns it, or why there is nothing to load (so that an empty file does not replace what is loaded)
 */
function nonEmpty(metadata: Metadata): Metadata | MetadataProblem {
  return metadata.size > 0 ? metadata : { code: 'noParameters' }
}

/**
 * Whether what `parseMetadata` gave is metadata.
 *
 * @param parsed what it gave
 * @returns true for metadata, false for a problem
 */
export function isMetadata(parsed: Metadata | MetadataProblem): parsed is Metadata {
  return parsed instanceof Map
}

/**
 * Whether a JSON file is ArduPilot's: it starts with `"json": { "version": … }` (the real one has a number, a copy may not).
 *
 * @param d the file's top object
 * @returns true for ArduPilot's apm.pdef.json
 */
const isArduPilot = (d: Raw): boolean => objectOf(d.json) !== undefined && d.format === undefined

/**
 * A file of our own format.
 *
 * @param d the file's top object
 * @returns the metadata, or why it isn't
 */
function fromOwnFile(d: Raw): Metadata | MetadataProblem {
  if (d.version !== 1) {
    return { code: 'metadataVersion', version: shown(d.version) }
  }
  const params = objectOf(d.params)

  return params ? nonEmpty(fromOwn(params)) : { code: 'noParams' }
}

/**
 * A JSON file that is ours or ArduPilot's.
 *
 * @param d the file's top object
 * @returns the metadata, or why it isn't
 */
function fromObject(d: Raw): Metadata | MetadataProblem {
  if (isArduPilot(d)) {
    return nonEmpty(fromArduPilot(d))
  }

  return d.format === METADATA_FORMAT ? fromOwnFile(d) : { code: 'notMetadata' }
}

/**
 * A JSON metadata file.
 *
 * @param text the file's text
 * @returns the metadata, or why it isn't (an XML file that is not ArduPilot's says so)
 */
function fromJson(text: string): Metadata | MetadataProblem {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { code: text.trimStart().startsWith('<') ? 'xml' : 'notJson' }
  }

  return fromObject(objectOf(data) ?? {})
}

/**
 * What ArduPilot reads only as it starts although its definitions don't say so: a QuadPlane's motors and tilt are built from
 * these at boot (as Methodic Configurator 41c62c41 found).
 */
export const REBOOT_ANYWAY: readonly string[] = ['Q_FRAME_CLASS', 'Q_FRAME_TYPE', 'Q_TILT_TYPE']

/**
 * The metadata, with those that need a reboot anyway marked so.
 *
 * @param metadata the metadata, or why there is none
 * @returns the same, marked
 */
function withReboots(metadata: Metadata | MetadataProblem): Metadata | MetadataProblem {
  if (!(metadata instanceof Map)) {
    return metadata
  }
  const marked = REBOOT_ANYWAY.flatMap(name => {
    const meta = metadata.get(name)

    return meta === undefined ? [] : [[name, { ...meta, rebootRequired: true }] as const]
  })

  return marked.length === 0 ? metadata : new Map([...metadata, ...marked])
}

/**
 * Reads a metadata file: ArduPilot's apm.pdef.xml or apm.pdef.json, or our own format.
 *
 * @param text the file's text
 * @returns the metadata by parameter name, or why it isn't metadata
 */
export function parseMetadata(text: string): Metadata | MetadataProblem {
  return withReboots(isPdefXml(text) ? nonEmpty(parsePdefXml(text)) : fromJson(text))
}

/**
 * Why a value is not one of the named values, or null when it is (or there are none).
 *
 * @param values the named values
 * @param value the value
 * @returns the warning, or null
 */
function valuesWarning(values: Record<string, string> | undefined, value: number): MetaWarning | null {
  if (values === undefined || Object.keys(values).length === 0 || String(value) in values) {
    return null
  }

  return { code: 'values', allowed: Object.entries(values).map(([code, name]) => ({ value: code, name })) }
}

/**
 * Whether a value is within limits.
 *
 * @param value the value
 * @param min the lowest, if any
 * @param max the highest, if any
 * @returns true when it is not under the lowest nor over the highest
 */
function inRange(value: number, min: number | undefined, max: number | undefined): boolean {
  const above = min === undefined || value >= min
  const below = max === undefined || value <= max

  return above && below
}

/**
 * Why a value is outside the range, or null when it is in it.
 *
 * @param meta what is known of the parameter
 * @param value the value
 * @returns the warning, or null
 */
function rangeWarning(meta: ParamMeta, value: number): MetaWarning | null {
  const { min, max, units } = meta
  if (inRange(value, min, max)) {
    return null
  }

  return compact<RangeWarning>({ code: 'range', min, max, units })
}

/**
 * Why `value` is not what `meta` says is usual (its range or its values), or null. This is a warning, not a refusal: the
 * ranges and the values of a definition file are advisory (a vehicle can take more than an older file lists), the vehicle
 * validates, and the read-back says what it kept.
 *
 * @param meta what's known about the parameter
 * @param value the new value
 * @returns the warning, or null
 */
export function checkMeta(meta: ParamMeta | undefined, value: number): MetaWarning | null {
  // (rounded: the float of 0.1 is a little over a highest value of 0.1)
  const n = rounded(value)

  return meta === undefined ? null : valuesWarning(meta.values, n) ?? rangeWarning(meta, n)
}
