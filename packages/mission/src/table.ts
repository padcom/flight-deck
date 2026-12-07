// The mission as a table: what a cell of an item is, for the columns that can be edited. It is the same model as the
// form has (the catalog's fields read and write the same parameters, with the same rules), so what is typed in a cell is the edit
// the form would make, and the plan's problems say which cell is wrong by the same keys and field ids.
import { definitionOf, isFor, keepsFrame } from './catalog'
import type { CommandDef, Field, VehicleFamily } from './commandTypes'
import { FRAME_ABOVE_HOME, FRAME_ABSOLUTE, FRAME_TERRAIN, type PlanItem } from './model'
import type { Problem } from './validate'

/** The columns that can be edited: the place, the altitude and its frame, and the (up to four) fields of the item's command. */
export type EditColumn = 'lat' | 'lon' | 'alt' | 'frame' | 's1' | 's2' | 's3' | 's4' | 's5' | 's6'

/** The editable columns, left to right. */
export const EDIT_COLUMNS: readonly EditColumn[] = ['lat', 'lon', 'alt', 'frame', 's1', 's2', 's3', 's4', 's5', 's6']

/** How tall a row is (px): the kit's table draws only the rows that are in view, so every row is the same height. */
export const ROW_PX = 52

/** What a cell is: a number to type or one of a few choices to pick. */
export interface CellSpec {
  /** A number typed, or one of a few choices. */
  kind: 'number' | 'choice'
  /** The message that names it. */
  labelKey: string
  /** A unit shown beside it. */
  unit?: string | undefined
  /** The decimals it is shown to (else the digits that mean something). */
  decimals?: number
  /** What the item says now (a choice's value; a number, or null when none is given). */
  value: number | null
  /** The choices of a `choice` cell. */
  choices?: readonly { value: number, labelKey: string }[] | undefined
  /** The change to the item that sets the cell. */
  write(value: number | null): Partial<PlanItem>
  /** The keys of the problems that say this cell is wrong. */
  keys: readonly string[]
  /** The id of the field, when the problems name it (`params.field`). */
  fieldId?: string
}

/** The problems that are about the place, and about the altitude. */
const PLACE_KEYS = ['noPlace', 'offGlobe', 'atZero']
const ALTITUDE_KEYS = ['noAltitude', 'altHigh', 'altLow', 'takeoffAltitude']

/** The problems that are about a field without naming it (a jump to an item that is not there is about its target). */
const FIELD_KEYS: Record<string, readonly string[]> = { jumpTo: ['jumpTarget'] }

/** The frames an altitude may be measured from. */
const FRAMES = [
  { value: FRAME_ABOVE_HOME, labelKey: 'plan.frame.home' },
  { value: FRAME_ABSOLUTE, labelKey: 'plan.frame.sea' },
  { value: FRAME_TERRAIN, labelKey: 'plan.frame.terrain' },
] as const

/**
 * The cell of a latitude or a longitude.
 *
 * @param axis which
 * @returns what makes the cell, for an item of a command
 */
function place(axis: 'lat' | 'lon'): (item: PlanItem, def: CommandDef) => CellSpec | null {
  const cell = (item: PlanItem): CellSpec => ({
    kind: 'number',
    labelKey: `plan.table.col.${axis}`,
    value: item[axis],
    decimals: 7,
    write: value => ({ [axis]: value }),
    keys: PLACE_KEYS,
  })

  return (item, def) => (def.place === 'none' ? null : cell(item))
}

/**
 * The cell of the altitude.
 *
 * @param item the item
 * @param def its command
 * @returns the cell, or null for a command with no altitude
 */
function altitude(item: PlanItem, def: CommandDef): CellSpec | null {
  return def.altitude
    ? {
      kind: 'number', labelKey: 'plan.field.altitude', unit: 'm', value: item.alt, keys: ALTITUDE_KEYS,
      write: value => ({ alt: value }),
    }
    : null
}

/**
 * The cell of the frame of the altitude.
 *
 * @param item the item
 * @param def its command
 * @returns the cell, or null for a command whose frame the vehicle does not keep
 */
function frame(item: PlanItem, def: CommandDef): CellSpec | null {
  return keepsFrame(def)
    ? {
      kind: 'choice',
      labelKey: 'plan.table.col.frame',
      value: item.frame,
      choices: FRAMES,
      write: value => ({ frame: value ?? item.frame }),
      keys: [],
    }
    : null
}

/**
 * The cell of a field of the command.
 *
 * @param field the field
 * @param item the item
 * @returns the cell
 */
function settingOf(field: Field, item: PlanItem): CellSpec {
  return {
    kind: field.kind,
    labelKey: field.labelKey,
    unit: field.unit,
    value: field.read(item),
    choices: field.choices,
    write: value => field.write(item, value),
    keys: FIELD_KEYS[field.id] ?? [],
    fieldId: field.id,
  }
}

/**
 * The cell of one of the fields of the command, by its place in the command's form.
 *
 * @param index which field (from 0)
 * @returns what makes the cell
 */
function setting(index: number): (item: PlanItem, def: CommandDef) => CellSpec | null {
  return (item, def) => {
    const field = def.fields[index]

    return field ? settingOf(field, item) : null
  }
}

/** What makes the cell of each column. */
const CELLS: Record<EditColumn, (item: PlanItem, def: CommandDef) => CellSpec | null> = {
  lat: place('lat'),
  lon: place('lon'),
  alt: altitude,
  frame,
  s1: setting(0),
  s2: setting(1),
  s3: setting(2),
  s4: setting(3),
  s5: setting(4),
  s6: setting(5),
}

/**
 * What a cell of an item is.
 *
 * @param item the item
 * @param column the column
 * @param family the kind of vehicle the mission is for (null: not known, so that every field is there)
 * @returns the cell, or null when the item's command has nothing in this column
 */
export function cellOf(item: PlanItem, column: EditColumn, family: VehicleFamily | null = null): CellSpec | null {
  const def = definitionOf(item.command)

  return CELLS[column](item, { ...def, fields: def.fields.filter(field => isFor(field, family)) })
}

/**
 * The problems that say a cell is wrong.
 *
 * @param problems the problems of the item
 * @param cell the cell
 * @returns them
 */
export function problemsOfCell(problems: readonly Problem[], cell: CellSpec): Problem[] {
  const named = (problem: Problem): boolean => cell.fieldId !== undefined && problem.params?.field === cell.fieldId

  return problems.filter(problem => cell.keys.includes(problem.key) || named(problem))
}

/**
 * The problems of an item that no cell takes: the ones about the item as a whole (a takeoff that is not first), or about a field
 * that has no cell (the yaw).
 *
 * @param item the item
 * @param problems the problems of the item
 * @returns them
 */
export function problemsOfRow(item: PlanItem, problems: readonly Problem[]): Problem[] {
  const taken = new Set<Problem>()
  for (const column of EDIT_COLUMNS) {
    const cell = cellOf(item, column)
    if (cell) {
      problemsOfCell(problems, cell).forEach(problem => taken.add(problem))
    }
  }

  return problems.filter(problem => !taken.has(problem))
}
