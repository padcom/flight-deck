// The Quick view's layout: how many columns and rows of cells it has and which value each shows, kept in this window's storage,
// and which cell's value is being chosen. It begins as Mission Planner's does: two columns of three.
import { type ComputedRef, type InjectionKey, type Ref, computed, inject, ref } from 'vue'
import { type SettingReader, type SettingsStorage, namesSetting, persisted } from '../settings'
import { QUICK_FIELDS, type QuickField, quickField } from './fields'

/** The Quick view's layout. */
export interface QuickLayout {
  /** How many columns of cells. */
  columns: number
  /** How many rows. */
  rows: number
  /** The value of each cell, row by row. Those past the last cell are kept for when there are more cells again. */
  fields: string[]
}

/** The most columns, and rows, there can be. */
export const MAX_COLUMNS = 6

export const MAX_ROWS = 10

/** The values the cells show until others are chosen: Mission Planner's six, then what is wanted next. */
const DEFAULT_FIELDS = [
  'altitude',
  'groundspeed',
  'wpDist',
  'yaw',
  'climb',
  'toHome',
  'voltage',
  'battery',
  'satellites',
  'timeInAir',
  'latitude',
  'longitude',
]

/** Mission Planner's layout. */
const DEFAULT_LAYOUT: QuickLayout = { columns: 2, rows: 3, fields: [] }

/** What the commands and the Quick view share. */
export interface QuickState {
  /** The layout. */
  readonly layout: Ref<QuickLayout>
  /** The value of each cell, row by row. */
  readonly cells: ComputedRef<readonly QuickField[]>
  /** The cell whose value is being chosen (from 0), or null. */
  readonly choosing: Ref<number | null>
  /** The values the Tuning view draws. */
  readonly tuning: Ref<string[]>
  /** The tab of Flight Data that is shown. */
  readonly tab: Ref<string>
  /** Shows a value in a cell. */
  set(cell: number, field: string): void
  /** Sets how many columns and rows there are. */
  resize(columns: number, rows: number): void
  /** Puts Mission Planner's layout back. */
  reset(): void
}

/** Where the layout is kept. */
const QUICK_KEY = 'flight-deck:quick'

/**
 * Whether a number of columns or rows is one there can be.
 *
 * @param n the number
 * @param most the most there can be
 * @returns true when it is
 */
const fits = (n: unknown, most: number): boolean => Number.isInteger(n) && Number(n) >= 1 && Number(n) <= most

/**
 * Reads a kept layout.
 *
 * @param raw the stored value
 * @returns the layout, or undefined when it is not one
 */
const readLayout: SettingReader<QuickLayout> = raw => {
  const { columns, rows, fields } = { ...raw as Partial<QuickLayout> | null }
  const sound = fits(columns, MAX_COLUMNS) && fits(rows, MAX_ROWS) && Array.isArray(fields)

  return sound ? { columns, rows, fields: fields.map(String) } as QuickLayout : undefined
}

/** The names cells take their values from when none was chosen: the first that no other cell shows. */
const OFFERED = [...new Set([...DEFAULT_FIELDS, ...QUICK_FIELDS.map(field => field.id)])]

/**
 * The value of each cell: the one chosen, else the first that no cell shows yet.
 *
 * @param layout the layout
 * @returns the values, row by row
 */
function cellsOf(layout: QuickLayout): QuickField[] {
  const chosen = Array.from({ length: layout.columns * layout.rows }, (_, cell) => quickField(layout.fields[cell]))
  const taken = new Set(chosen.map(field => field?.id))
  const free = OFFERED.filter(id => !taken.has(id))

  return chosen.map(field => field ?? quickField(free.shift())!)
}

/**
 * The state of the Quick view.
 *
 * @param storage where the layout is kept
 * @returns the state
 */
export function createQuickState(storage: SettingsStorage): QuickState {
  const layout = persisted<QuickLayout>(storage, QUICK_KEY, DEFAULT_LAYOUT, readLayout)
  const cells = computed(() => cellsOf(layout.value))

  return {
    layout, cells, choosing: ref(null), tab: ref('quick'),
    tuning: persisted(storage, 'flight-deck:tuning', ['roll', 'pitch'], namesSetting),
    set: (cell, field) => {
      const fields = [...cells.value.map(one => one.id), ...layout.value.fields.slice(cells.value.length)]
      fields[cell] = field
      layout.value = { ...layout.value, fields }
    },
    resize: (columns, rows) => {
      layout.value = { ...layout.value, columns, rows }
    },
    reset: () => {
      layout.value = { ...DEFAULT_LAYOUT }
    },
  }
}

/** Where the state is provided. */
export const QUICK: InjectionKey<QuickState> = Symbol('quick')

/**
 * The Quick view's state the app provided.
 *
 * @returns the state
 */
export function useQuick(): QuickState {
  const quick = inject(QUICK)
  if (quick === undefined) {
    throw new Error('no Quick view state was provided')
  }

  return quick
}
