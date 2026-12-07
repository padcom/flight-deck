<template>
  <div class="plan-table">
    <DataTable
      v-model:selected="selectedId"
      :rows="rows"
      :columns="columns"
      :row-key="rowKey"
      :row-px="ROW_PX"
      :row-class="rowClass"
      :row-attrs="rowAttrs"
      :label="t('plan.table.label')"
      :help="t('plan.table.help')"
      fields
    >
      <template #cell="{ row, column, stop }">
        <!-- The number is text, not a field: the cell itself takes the focus when it is the one tab stop. -->
        <span v-if="column.id === 'number'" class="plan-td plan-td-no" :tabindex="stop ? 0 : -1">
          <input
            type="checkbox" tabindex="-1" :checked="state.marked.value.has(row.item.id)"
            :aria-label="t('plan.table.mark', { number: row.index + 1 })" @click.stop="state.toggleMark(row.item.id)"
          >
          <span>{{ row.index + 1 }}</span>
          <template v-if="row.words !== ''">
            <span class="plan-td-mark" aria-hidden="true" :title="row.words">!</span>
            <span class="visually-hidden">{{ row.words }}</span>
          </template>
        </span>
        <span v-else-if="column.id === 'command'" class="plan-td">
          <Select
            class="plan-cell-input"
            :model-value="String(row.item.command)"
            :options="commandsFor(row.item)"
            :aria-label="t('plan.table.col.command')"
            :tabindex="stop ? 0 : -1"
            @update:model-value="state.changeCommand(row.item.id, Number($event))"
          />
        </span>
        <span v-else-if="LEG_COLUMNS.includes(column.id)" class="plan-td plan-td-leg" :tabindex="stop ? 0 : -1">
          {{ legText(row.item.id, column.id) }}
        </span>
        <PlanTableCell
          v-else
          :item="row.item"
          :column="column.id as EditColumn"
          :cell="cellFor(row.item, column.id as EditColumn)"
          :problems="cellProblems(row, column.id as EditColumn)"
          :stop="stop"
          @write="state.update(row.item.id, $event)"
        />
      </template>
    </DataTable>
  </div>
</template>

<script setup lang="ts">
// The items of the plan as a table, to edit them as in a spreadsheet: a row for an item, a cell for its place, its altitude
// and frame and the (up to six) fields of its command; the same fields as the form has, so what is typed is the same edit and
// goes into the same history, and the cell the plan says is wrong says so in words. It is the kit's table
// (DataTable) as a table of FIELDS: the cells are the form's fields, always there; only the rows in view are
// drawn, the grid is ONE tab stop, and the keys are a spreadsheet's (up and down, Enter, a page, left and right from the edge of
// a field's text). The selected item is the row the cursor is in, and the other way round: selecting an item elsewhere shows
// its row. Nothing here is sent to a vehicle.
import { type Column, DataTable, Select } from '@flight-deck/design'
import {
  type CellSpec, EDIT_COLUMNS, type EditColumn, type PlanItem, type Problem, ROW_PX, cellOf, commandsOf,
  definitionOf, isNamed, legsOf, problemsOfCell, problemsOfRow,
} from '@flight-deck/mission'
import { modeFamilyOf } from '@flight-deck/contract'
import { computed, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useVehicle } from '../backend/vehicle'
import PlanTableCell from './PlanTableCell.vue'
import { problemWords } from './problemWords'
import { usePreferences } from '../preferences'
import { LENGTHS, type LengthUnit, inLength } from '../units'
import { usePlan } from './state'

/** A row of the table: the item, its place in the plan, its problems, and the words of those that are no cell's. */
interface PlanRow {
  /** The item. */
  item: PlanItem
  /** Its place in the plan (from 0). */
  index: number
  /** The problems the plan says of it. */
  problems: readonly Problem[]
  /** The words of its problems that are about no cell (a yaw that is missing), or '' for none. */
  words: string
}

/** The widths of the columns (px): the number, the command, then the editable ones. */
const WIDTHS: Record<string, number> = {
  number: 80, distance: 96, bearing: 80, gradient: 80, command: 208, lat: 168, lon: 168, alt: 104, frame: 160,
  s1: 224, s2: 224, s3: 224, s4: 224, s5: 224, s6: 224,
}
/** What an item without a problem has. */
const NONE: readonly Problem[] = []

const { t, locale } = useI18n()
const state = usePlan()
const items = computed(() => state.plan.value.items)

/** The problems the plan says, by the item they are about (the plan's as a whole belong to no row). */
const problemsByItem = computed(() => {
  const found = new Map<number, Problem[]>()
  for (const problem of state.problems.value) {
    if (problem.itemId !== null) {
      found.set(problem.itemId, [...(found.get(problem.itemId) ?? []), problem])
    }
  }

  return found
})

/** The rows made last, by their items: a row whose item, place and problems are the same is the same object. */
let made = new WeakMap<PlanItem, PlanRow>()

/**
 * Whether two lists of problems say the same (validation makes new ones each time).
 *
 * @param a one
 * @param b the other
 * @returns true when they do
 */
function sameProblems(a: readonly Problem[], b: readonly Problem[]): boolean {
  return a === b || (a.length === b.length && JSON.stringify(a) === JSON.stringify(b))
}

/**
 * Whether a row made before shows what a new one would: the same place and the same problems (its item is the same object).
 *
 * @param before the row made before
 * @param index the item's place now
 * @param problems its problems now
 * @returns true when it does
 */
function stillShows(before: PlanRow, index: number, problems: readonly Problem[]): boolean {
  return before.index === index && sameProblems(before.problems, problems)
}

/**
 * A row of the table: the one made before when nothing it shows changed, so that the table draws again only the rows that did
 * (an edit of one cell replaces that item, and the plan's other items stay the same objects).
 *
 * @param item the item
 * @param index its place
 * @returns the row
 */
function rowOf(item: PlanItem, index: number): PlanRow {
  const problems = problemsByItem.value.get(item.id) ?? NONE
  const before = made.get(item)

  if (before && stillShows(before, index, problems)) {
    return before
  }
  const words = problemsOfRow(item, problems).map(problem => problemWords(problem, item, t)).join(' ')
  const row = { item, index, problems, words }
  made.set(item, row)

  return row
}

const rows = computed(() => items.value.map(rowOf))
// (the words are the page's language: in another, every row is made again)
watch(locale, () => {
  made = new WeakMap()
})

/**
 * A column of the table.
 *
 * @param id its id
 * @param more what else it is
 * @returns the column
 */
function column(id: string, more: Partial<Column<PlanRow>> = {}): Column<PlanRow> {
  return {
    id, header: '', width: WIDTHS[id]!, sortable: false, resizable: false, value: row => row.index, ...more,
  }
}

const vehicle = useVehicle()
/** The kind of vehicle the mission is for, once there is one. */
const family = computed(() => {
  const type = vehicle.state.value.heartbeat?.type

  return type === undefined ? null : modeFamilyOf(type)
})

const { units } = usePreferences()

/**
 * The unit of a column's lengths.
 *
 * @param id the column
 * @returns its unit
 */
const unitOf = (id: string): LengthUnit => units.value[id === 'alt' ? 'height' : 'length']

/**
 * A cell in another unit.
 *
 * @param cell the cell
 * @param unit the unit
 * @returns the cell
 */
function scaled(cell: CellSpec, unit: LengthUnit): CellSpec {
  const factor = LENGTHS[unit]
  const times = (value: number | null, by: number): number | null => (value === null ? null : value * by)

  return {
    ...cell, unit, value: cell.value === null ? null : Math.round(cell.value * factor * 100) / 100,
    write: value => cell.write(times(value, 1 / factor)),
  }
}

/**
 * A cell with its metres in the unit chosen.
 *
 * @param cell the cell
 * @param id its column
 * @returns the cell
 */
function inUnits(cell: CellSpec | null, id: EditColumn): CellSpec | null {
  const unit = unitOf(id)

  return cell?.unit === 'm' && unit !== 'm' ? scaled(cell, unit) : cell
}

/**
 * What a cell is.
 *
 * @param item the item
 * @param id the column
 * @returns the cell, or null for none
 */
function cellFor(item: PlanItem, id: EditColumn): CellSpec | null {
  return inUnits(cellOf(item, id, family.value), id)
}

/** The columns that say what is between an item and the one before it. */
const LEG_COLUMNS = ['distance', 'bearing', 'gradient']
const legs = computed(() => {
  const home = vehicle.state.value.home ?? state.home.value

  return legsOf(state.plan.value, home && { lat: home.lat, lon: home.lon })
})

/**
 * What is between an item and the one before it.
 *
 * @param id the item
 * @param what the column
 * @returns the text
 */
function legText(id: number, what: string): string {
  const leg = legs.value.get(id)
  if (leg === undefined) {
    return ''
  }
  const texts: Record<string, string> = {
    distance: inLength(leg.distance, units.value).toFixed(1), bearing: `${leg.bearing.toFixed(0)}°`,
    gradient: leg.gradient === null ? '' : `${leg.gradient.toFixed(1)} %`,
  }

  return texts[what]!
}

/** The columns of the settings few commands have. */
const LAST_COLUMNS: readonly EditColumn[] = ['s5', 's6']

/**
 * Whether an item has something in a column.
 *
 * @param id the column
 * @returns true when one has
 */
function isUsed(id: EditColumn): boolean {
  return items.value.some(item => cellFor(item, id) !== null)
}

/** The columns there are: those of the last settings only when an item has that many. */
const shownColumns = computed(() => EDIT_COLUMNS.filter(id => !LAST_COLUMNS.includes(id) || isUsed(id)))

/**
 * A column of fields.
 *
 * @param id the column
 * @returns it
 */
function headed(id: EditColumn): Column<PlanRow> {
  const header = id.startsWith('s')
    ? t('plan.table.col.setting', { number: Number(id.slice(1)) })
    : t(`plan.table.col.${id}`, { unit: unitOf(id) })

  return column(id, { header })
}

const columns = computed<Column<PlanRow>[]>(() => [
  column('number', { header: t('plan.table.col.number'), rowHeader: true }),
  column('command', { header: t('plan.table.col.command') }),
  ...shownColumns.value.slice(0, 4).map(headed),
  ...LEG_COLUMNS.map(id => column(id, { header: t(`plan.table.col.${id}`, { unit: units.value.length }), align: 'end' })),
  ...shownColumns.value.slice(4).map(headed),
])

/** The selected item, as the table's selected row (the table's cursor is in it, and the other way round). */
const selectedId = computed<number | null>({
  get: () => state.selected.value ?? null,
  set: id => {
    if (id !== null && id !== state.selected.value) {
      state.select(id)
    }
  },
})

/**
 * What names a row: its item's id.
 *
 * @param row the row
 * @returns the id
 */
const rowKey = (row: PlanRow): number => row.item.id

/**
 * A row that has a problem no cell has is marked.
 *
 * @param row the row
 * @returns the class, or undefined
 */
const rowClass = (row: PlanRow): string | undefined => (row.words === '' ? undefined : 'bad')

/**
 * What the page finds a row by: its item's id.
 *
 * @param row the row
 * @returns the attributes
 */
const rowAttrs = (row: PlanRow): Record<string, string> => ({ 'data-row': String(row.item.id) })

const commandOptions = computed(() => commandsOf(family.value)
  .map(def => ({ value: String(def.command), label: t(`plan.cmd.${def.id}`) })))

/**
 * The commands an item may be: those of the vehicle, and its own when it is none of them.
 *
 * @param item the item
 * @returns the options
 */
function commandsFor(item: PlanItem): { value: string, label: string }[] {
  const { command } = item
  const name = isNamed(command) ? t(`plan.cmd.${definitionOf(command).id}`) : t('plan.cmd.other', { command })
  const known = commandOptions.value.some(option => option.value === String(command))
  const own = known ? [] : [{ value: String(command), label: name }]

  return [...own, ...commandOptions.value]
}

/**
 * The problems of a row that are about a cell.
 *
 * @param row the row
 * @param id the column
 * @returns them
 */
function cellProblems(row: PlanRow, id: EditColumn): Problem[] {
  const cell = cellFor(row.item, id)

  return cell ? problemsOfCell(row.problems, cell) : []
}
</script>
