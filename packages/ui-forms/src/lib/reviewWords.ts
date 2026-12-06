// What the review of a file and the comparison say, from plain values (no DOM), from Drone Configurator's
// lib/params/compareView.ts and lib/params/snapshotImport.ts (MIT): the heading and the column by where the values come from,
// the cells of a compared row, the result of a change under review, the summaries.
import {
  type Change,
  type CompareCounts,
  type CompareRow,
  type MetaWarning,
  type ParamMeta,
  type ReviewSource,
  textsOf,
  valueText,
} from '@flight-deck/param-metadata'
import { type Translate, problemText, warningText } from './paramWords'

/** The words of a review or a comparison that depend on where the values come from. */
export interface SourceWords {
  /** The heading. */
  heading: string
  /** The heading of the column of the other values. */
  column: string
}

/**
 * The heading and the column for a snapshot, a parameter file or the firmware's defaults.
 *
 * @param source where the values come from
 * @param translate looks up a message
 * @returns the words
 */
export function sourceWords(source: ReviewSource, translate: Translate): SourceWords {
  if (source.kind === 'snapshot') {
    const heading = translate('forms.import.from', { savedAt: source.savedAt })

    return { heading, column: translate('forms.import.column.snapshot') }
  }
  if (source.kind === 'defaults') {
    return { heading: translate('forms.import.fromDefaults'), column: translate('forms.import.column.defaults') }
  }
  const format = translate(`forms.paramFile.format.${source.format}`)

  return { heading: translate('forms.import.fromFile', { format }), column: translate('forms.import.column.file') }
}

/** What a row says of itself, with how it looks: `warn` when it is a reason or a warning (said in words too). */
export interface Said {
  /** What it says. */
  text: string
  /** How it looks. */
  tone: 'warn' | ''
}

/**
 * What the metadata finds unusual about a value, as the row says it.
 *
 * @param warning the warning, or null
 * @param translate looks up a message
 * @returns the words (none without a warning)
 */
function unusual(warning: MetaWarning | null, translate: Translate): Said {
  return warning === null
    ? { text: '', tone: '' }
    : { text: translate('forms.import.unusual', { warning: warningText(warning, translate) }), tone: 'warn' }
}

/**
 * What a change under review says: why it cannot be made, what the metadata finds unusual about it, or nothing.
 *
 * @param change the change
 * @param translate looks up a message
 * @returns the words
 */
export function changeSaid(change: Change, translate: Translate): Said {
  if (change.problem !== null) {
    return { text: problemText(change.problem, translate), tone: 'warn' }
  }

  return unusual(change.warning, translate)
}

/**
 * How a row of the comparison compares, in words.
 *
 * @param row the row
 * @param translate looks up a message
 * @returns the status
 */
function statusOf(row: CompareRow, translate: Translate): Said {
  if (row.change === null) {
    const key = row.status === 'vehicleOnly' ? 'forms.compare.status.vehicleOnly' : 'forms.compare.status.same'

    return { text: translate(key), tone: '' }
  }
  const said = changeSaid(row.change, translate)

  return said.text === '' ? { text: translate('forms.compare.status.differs'), tone: '' } : said
}

/** The cells of a compared row, as text. */
export interface CompareCells {
  /** The value on the vehicle (its name or units from the metadata), or the mark of no value. */
  vehicle: string
  /** The value on the other side, the same way. */
  other: string
  /** How the two compare, or why the row can't be copied, or what is unusual about the value. */
  status: string
  /** `warn` when the status is a reason or a warning. */
  tone: 'warn' | ''
}

/**
 * A value, or the mark of none.
 *
 * @param value the value, or null
 * @param meta the parameter's metadata
 * @param translate looks up a message
 * @param say the number as text
 * @returns the text
 */
function shown(value: number | null, meta: ParamMeta | undefined, translate: Translate, say: (n: number) => string): string {
  return value === null ? translate('forms.import.noValue') : valueText(value, meta, say)
}

/**
 * The cells of a compared row.
 *
 * @param row the row
 * @param meta the parameter's metadata, if loaded
 * @param translate looks up a message
 * @returns the text of each cell
 */
export function cellsOf(row: CompareRow, meta: ParamMeta | undefined, translate: Translate): CompareCells {
  const status = statusOf(row, translate)
  const mine = row.param?.value ?? null
  const say = textsOf(mine, row.other)

  return {
    vehicle: shown(mine, meta, translate, say),
    other: shown(row.other, meta, translate, say),
    status: status.text,
    tone: status.tone,
  }
}

/**
 * The summary above the comparison: how many rows of each kind.
 *
 * @param counts the counts
 * @param translate looks up a message
 * @returns the summary
 */
export function compareSummary(counts: CompareCounts, translate: Translate): string {
  return translate('forms.compare.summary', {
    differ: counts.differs,
    vehicleOnly: counts.vehicleOnly,
    otherOnly: counts.otherOnly,
    same: counts.same,
  })
}
