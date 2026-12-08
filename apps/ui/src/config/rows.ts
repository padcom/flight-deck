// A page (descriptor.ts) as PanelForm rows, with what is known of each parameter now: its facts, its metadata with the spec's
// range over it, its type, why its last write was rejected. Pure: the store and the words come in as functions.
import { type FieldFacts, type ParamMeta, compact } from '@flight-deck/param-metadata'
import type { FormRow, ParamRow } from '@flight-deck/ui-forms'
import type { PageDescriptor, ParamItem } from './descriptor'

/** What the rows are made from. */
export interface RowSource {
  /** What a field of the parameter knows. */
  facts(name: string): FieldFacts
  /** Its metadata, if any. */
  meta(name: string): ParamMeta | undefined
  /** Its type on the vehicle. */
  typeOf(name: string): string | undefined
  /** Why its last write was rejected, in words. */
  rejection(name: string): string | undefined
  /** A message. */
  say(key: string): string
  /** The fields are off (no vehicle). */
  disabled: boolean
}

/**
 * The metadata's name of a value.
 *
 * @param meta the metadata
 * @param value the value
 * @param fallback the name without one
 * @returns the name
 */
const nameOf = (meta: ParamMeta | undefined, value: number, fallback: string): string => meta?.values?.[value] ?? fallback

/**
 * Whether a parameter is a check box: one Mission Planner has for it, unless it can be more than two things by now.
 *
 * @param item the parameter
 * @param meta its metadata
 * @returns true when it is
 */
function isCheck(item: ParamItem, meta: ParamMeta | undefined): boolean {
  return item.values !== undefined && Object.keys(meta?.values ?? {}).length <= 2
}

/**
 * The names of a check box's two values: the metadata's, else On and Off.
 *
 * @param item the parameter
 * @param meta its metadata
 * @param say the words
 * @returns the values, or undefined for a parameter that is not a check box
 */
function checkValues(item: ParamItem, meta: ParamMeta | undefined, say: (key: string) => string): ParamMeta['values'] {
  if (!isCheck(item, meta)) {
    return undefined
  }
  const { on, off } = item.values!

  return { [off]: nameOf(meta, off, say('setup.off')), [on]: nameOf(meta, on, say('setup.on')) }
}

/**
 * A parameter's metadata with what the spec says over it: its range, and a check box's two values.
 *
 * @param item the parameter
 * @param meta its metadata
 * @param say the words
 * @returns the metadata, or undefined when there is none and the spec says nothing
 */
export function metaOf(item: ParamItem, meta: ParamMeta | undefined, say: (key: string) => string): ParamMeta | undefined {
  const values = checkValues(item, meta, say)
  if (item.range === undefined && values === undefined) {
    return meta
  }

  return { ...meta, ...item.range, ...(values === undefined ? {} : { values }) }
}

/**
 * The control a spec's parameter asks for: a check box is a choice of its two values, a designer's number is a number,
 * anything else is as the metadata says.
 *
 * @param item the parameter
 * @param meta its metadata
 * @returns the control, or undefined for the metadata's
 */
function controlOf(item: ParamItem, meta: ParamMeta | undefined): ParamRow['control'] {
  if (isCheck(item, meta)) {
    return 'enum'
  }

  return item.numeric === true ? 'number' : undefined
}

/**
 * The row of a parameter.
 *
 * @param item the parameter
 * @param source what the rows are made from
 * @returns the row
 */
function paramRow(item: ParamItem, source: RowSource): ParamRow {
  const meta = metaOf(item, source.meta(item.id), source.say)
  const type = source.typeOf(item.id)
  const rejection = source.rejection(item.id)

  const optional = compact<Pick<ParamRow, 'label' | 'meta' | 'type' | 'control' | 'rejection'>>({
    label: item.label === undefined ? undefined : source.say(item.label.key),
    control: controlOf(item, source.meta(item.id)),
    meta, type, rejection,
  })

  return { kind: 'param', id: item.id, facts: source.facts(item.id), disabled: source.disabled, ...optional }
}

/**
 * A page's rows.
 *
 * @param page the page
 * @param source what the rows are made from
 * @returns the rows
 */
export function formRows(page: PageDescriptor, source: RowSource): FormRow[] {
  return page.items.map(item => (item.kind === 'head'
    ? { kind: 'head', id: item.id, text: source.say(item.label.key) }
    : paramRow(item, source)))
}
