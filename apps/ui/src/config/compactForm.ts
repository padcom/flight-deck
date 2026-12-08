// The boxes of a compact form: under the headings of its rows, or, without any, by what the names of its parameters start with
// (MNT1_, CAM1_). Pure.
import type { FormRow, ParamRow } from '@flight-deck/ui-forms'

/** A box. */
export interface FormBox {
  /** Its heading; '' for none. */
  heading: string
  /** Its parameters. */
  rows: ParamRow[]
}

/**
 * What a parameter's name starts with.
 *
 * @param id the name
 * @returns the start, up to the first underscore
 */
const startOf = (id: string): string => id.split('_', 1)[0]!

/**
 * The boxes of parameters, by how their names start.
 *
 * @param rows the parameters
 * @returns the boxes; one without a heading when all start alike
 */
function byStart(rows: readonly ParamRow[]): FormBox[] {
  const starts = [...new Set(rows.map(row => startOf(row.id)))]

  return starts.length < 2
    ? [{ heading: '', rows: [...rows] }]
    : starts.map(heading => ({ heading, rows: rows.filter(row => startOf(row.id) === heading) }))
}

/**
 * The parameters under a heading.
 *
 * @param rows the rows after it
 * @returns those up to the next
 */
function under(rows: readonly FormRow[]): ParamRow[] {
  const end = rows.findIndex(row => row.kind === 'head')

  return rows.slice(0, end < 0 ? undefined : end).filter(row => row.kind === 'param')
}

/**
 * The boxes of rows.
 *
 * @param rows the rows
 * @returns the boxes, those without a parameter left out
 */
export function boxesOf(rows: readonly FormRow[]): FormBox[] {
  const first = under(rows)
  const headed = rows.flatMap((row, i) => (row.kind === 'head' ? [{ heading: row.text, rows: under(rows.slice(i + 1)) }] : []))
  const plain = headed.length === 0 && first.every(row => row.label === undefined)
  const own = plain ? byStart(first) : [{ heading: '', rows: first }]

  return [...own, ...headed].filter(box => box.rows.length > 0)
}
