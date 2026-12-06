// What a field of a parameter is made of, from its metadata (no DOM): the control it is drawn with (a number, a choice from
// names, the bits of a bitmask), the named values as options, and whether it holds whole numbers. What Drone Configurator's
// PanelField worked out from the metadata store; here from plain values, so that any interface can use it.
import type { ParamMeta } from './metadata'

/** One value a parameter can take, and its name (the shape of the design kit's EnumField options). */
export interface EnumOption {
  /** The number the vehicle stores. */
  value: number
  /** What it is called ("Return or land"). */
  label: string
}

/** The control a parameter is drawn with. */
export type ControlKind = 'number' | 'enum' | 'bits'

/**
 * Whether names by code have any.
 *
 * @param names the names (values or bits)
 * @returns true when there is at least one
 */
const hasAny = (names: Record<string, string> | undefined): boolean => Object.keys(names ?? {}).length > 0

/**
 * The control of a parameter: the bits of a bitmask when the metadata names bits, a choice when it names values, else a number.
 *
 * @param meta what is known of the parameter (none: a number)
 * @returns the control
 */
export function controlOf(meta: ParamMeta | undefined): ControlKind {
  const { bits, values } = meta ?? {}
  if (hasAny(bits)) {
    return 'bits'
  }

  return hasAny(values) ? 'enum' : 'number'
}

/**
 * The named values as options, lowest first; a code that is not a number is left out.
 *
 * @param values the metadata's values: code (as text) → name
 * @returns the options
 */
export function enumOptions(values: Record<string, string> | undefined): EnumOption[] {
  return Object.entries(values ?? {})
    .map(([value, label]) => ({ value: Number(value), label }))
    .filter(option => Number.isFinite(option.value))
    .sort((a, b) => a.value - b.value)
}

/**
 * Whether a parameter of a type holds whole numbers: every type but the floats does (unknown: not said).
 *
 * @param type the parameter's type (INT8, UINT16, REAL32 ...), if known
 * @returns true for an integer type
 */
export function isWholeType(type: string | undefined): boolean {
  return type !== undefined && !type.startsWith('REAL')
}
