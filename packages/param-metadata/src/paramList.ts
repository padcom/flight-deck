// The parameter list as the list's helpers have it, from plain values (no DOM), from Drone Configurator's lib/params/paramList.ts
// (MIT). The app gives each parameter as the vehicle reported it (`ParamEntry`: its name, value and type); the helpers work on
// `ListParam`, which has the name as `id` (as the natural order and the search do) and the kind the type decides (a whole
// number or a float), and the firmware's default where it is known.
import { isWholeType } from './fields'
import { type Grouping, groupOf, inGroup } from './paramGroups'

/** One parameter as the app gives it. */
export interface ParamEntry {
  /** Its name (`ARMING_CHECK`). */
  name: string
  /** Its value, as the vehicle holds it. */
  value: number
  /** Its type on the vehicle: INT8, UINT16, INT32, REAL32 and so on. */
  type: string
}

/** One parameter of the list. */
export interface ListParam {
  /** Its name. */
  id: string
  /** Its value. */
  value: number
  /** Its type on the vehicle. */
  type: string
  /** `int` for a whole-number type, `real` for a float. */
  kind: 'int' | 'real'
  /** The firmware's default, where it is known. */
  default?: number
}

/**
 * The parameters as the list's helpers take them.
 *
 * @param entries the parameters as the vehicle reported them
 * @param defaults the firmware's defaults by name, if known
 * @returns the list, in the same order
 */
export function listParams(entries: readonly ParamEntry[], defaults?: ReadonlyMap<string, number> | null): ListParam[] {
  return entries.map(({ name, value, type }) => {
    const known = defaults?.get(name)
    const kind = isWholeType(type) ? 'int' : 'real'

    return known === undefined ? { id: name, value, type, kind } : { id: name, value, type, kind, default: known }
  })
}

/**
 * The parameters matching the filter (case-insensitive, anywhere in the name), and in the chosen group.
 *
 * @param params every parameter
 * @param filter what the user typed
 * @param group the chosen group, or an empty string for all of them
 * @param grouping the group of a parameter (by its name, unless the metadata's is asked for)
 * @returns the matching parameters, in their order
 */
export function visibleParams<T extends { id: string }>(params: T[], filter: string, group = '', grouping?: Grouping): T[] {
  const needle = filter.trim().toUpperCase()
  const wanted = (param: T) => param.id.includes(needle) && inGroup(param.id, group, grouping ?? groupOf)

  return needle === '' && group === '' ? params : params.filter(wanted)
}
