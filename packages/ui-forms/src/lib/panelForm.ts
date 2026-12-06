// The rows a panel form is made of: the shared form of the specialist screens (a head, a note, a warning, a read-only value,
// a slider, a tick, a text field, an enum field, a button) and, added in Flight Deck, a parameter (a PanelField drawn from the
// parameter's metadata). The caller owns the values: a row says what it shows, and the form says what the user did (`change`
// with the row's id and the new value, `press` for a button, `keep` and `take` for a parameter's conflict).
import type { ControlKind, EnumOption, FieldFacts, ParamMeta } from '@flight-deck/param-metadata'

/** What every row has: an id, which is what `change` and `press` say. */
interface RowBase {
  /** Names the row among the form's rows. */
  id: string
}

/** A row with a label over (or beside) its control. */
interface LabelledRow extends RowBase {
  /** What the row is. */
  label: string
}

/** A small heading over the rows that follow, or a line of explanation, or something to take care of. */
export interface TextOnlyRow extends RowBase {
  /** `head` is a heading, `note` a line of explanation, `warn` a warning (read out as an alert, in the caution colour). */
  kind: 'head' | 'note' | 'warn'
  /** The words. */
  text: string
}

/** A label and a value that cannot be changed here. */
export interface InfoRow extends LabelledRow {
  /** Marks the row's kind. */
  kind: 'info'
  /** The value, as it is to be read. */
  value: string
}

/** A number in a range. */
export interface SliderRow extends LabelledRow {
  /** Marks the row's kind. */
  kind: 'slider'
  /** The number. */
  value: number
  /** The smallest. */
  min: number
  /** The largest. */
  max: number
  /** The step between numbers. */
  step: number
  /** The value as it is to be read, with its unit. */
  text: string
}

/** A tick. */
export interface CheckRow extends LabelledRow {
  /** Marks the row's kind. */
  kind: 'check'
  /** Whether it is ticked. */
  value: boolean
}

/** A text field for a value. */
export interface TextRow extends LabelledRow {
  /** Marks the row's kind. */
  kind: 'text'
  /** The text. */
  value: string
  /** What to show in the field while it is empty. */
  placeholder?: string
}

/** A number with names (see EnumField). */
export interface EnumRow extends LabelledRow {
  /** Marks the row's kind. */
  kind: 'enum'
  /** The number the vehicle holds. */
  value: number
  /** The names it can have. */
  options: EnumOption[]
}

/** A button. */
export interface ButtonRow extends LabelledRow {
  /** Marks the row's kind. */
  kind: 'button'
  /** How it is drawn (see Button). */
  tone?: 'default' | 'primary' | 'flight'
}

/**
 * A parameter: its control (a number, a choice from names, the bits of a bitmask), its label, unit, range and options from its
 * metadata, and what it says of itself (the vehicle's value, a draft, a write, a conflict). Its id is the parameter's name.
 */
export interface ParamRow extends RowBase {
  /** Marks the row's kind. */
  kind: 'param'
  /** What the row is (else the metadata's description, else the parameter's name). */
  label?: string
  /** What the vehicle holds, the draft, what it held when the draft was begun, and where the write is. */
  facts: FieldFacts
  /** What is known of the parameter (none: a plain number). */
  meta?: ParamMeta
  /** The parameter's type on the vehicle (INT8, REAL32 ...), if known. */
  type?: string
  /** Which control, when not the metadata's. */
  control?: ControlKind
  /** Why the vehicle rejected the last write. */
  rejection?: string
  /** The field is off for a reason of the caller's (no vehicle, armed). A read-only parameter is off anyway. */
  disabled?: boolean
}

/** Any row. */
export type FormRow = TextOnlyRow | InfoRow | SliderRow | CheckRow | TextRow | EnumRow | ButtonRow | ParamRow

/** What a row can change to. */
export type FormValue = number | string | boolean
