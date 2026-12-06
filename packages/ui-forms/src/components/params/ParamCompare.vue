<template>
  <section class="compare" :aria-label="t('forms.compare.region')">
    <header class="compare-head">
      <div>
        <h3>{{ heading }}</h3>
        <p v-if="side" class="compare-summary">{{ compareSummary(counts, t) }}</p>
      </div>
      <Button class="close-compare" @click="emit('close')">{{ t('forms.compare.close') }}</Button>
    </header>
    <p v-if="failure" class="compare-error" role="alert">{{ failure }}</p>
    <template v-if="side">
      <p v-if="side.vehicleWarning" class="review-warning" role="alert">
        {{ t('forms.import.itWas', { warning: otherVehicleText(side.vehicleWarning, t) }) }}
      </p>
      <ul v-if="side.notes.length > 0" class="review-notes" :aria-label="t('forms.import.notes')">
        <li v-for="note in side.notes" :key="noteText(note, t)">{{ noteText(note, t) }}</li>
      </ul>
      <div class="compare-filters">
        <Toggle v-model="filter.onlyDifferences" class="compare-only-differences">
          {{ t('forms.compare.onlyDifferences') }}
        </Toggle>
        <label class="compare-field">
          <span>{{ t('forms.compare.group') }}</span>
          <Select v-model="filter.group" class="compare-group" :options="groups" />
        </label>
        <label class="compare-field">
          <span>{{ t('forms.compare.search') }}</span>
          <TextInput v-model="filter.search" class="compare-search" mono autocomplete="off" />
        </label>
      </div>
      <div class="compare-table">
        <DataTable
          :rows="rows"
          :columns="columns"
          :row-key="rowKey"
          :filter="shows"
          :row-class="rowClass"
          :row-attrs="rowAttrs"
          :label="t('forms.compare.table')"
          :help="t('forms.compare.help')"
          fields
        >
          <template #cell="{ row, column, stop }">
            <span v-if="column.id === 'copy'" class="compare-td">
              <input
                type="checkbox"
                :data-copy="row.row.id"
                :tabindex="stop ? 0 : -1"
                :aria-label="t('forms.compare.copy', { id: row.row.id })"
                :checked="picked.includes(row.row.id)"
                :disabled="!row.copyable"
                @change="toggle(row.row.id)"
              >
            </span>
            <span v-else class="compare-td" :class="column.id" :tabindex="stop ? 0 : -1">{{ column.value(row) }}</span>
          </template>
        </DataTable>
      </div>
      <div class="review-actions">
        <p class="review-status" role="status">{{ pickedText }}</p>
        <Button class="compare-stage" variant="primary" :disabled="picked.length === 0" @click="stage">
          {{ t('forms.compare.stage', { count: picked.length }) }}
        </Button>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
// The vehicle's parameters next to a parameter file, a snapshot or the firmware's defaults: Mission Planner's Compare, as Drone
// Configurator has it (components/params/ParamCompare.vue, MIT). One row a parameter, with the value on each side (with its name
// or its units from the metadata), how they compare, and a tick to copy the other value across. Only the differences show at
// first; a group and a search narrow the rows. The table is the design's DataTable (only the rows in view are drawn, one tab
// stop, a spreadsheet's keys; Space ticks).
//
// The other side comes in as a prop: the text of a file (the app reads it, after its file dialog) or the firmware's defaults.
// Nothing is written from here: the rows copied across are said (`stage`, with their values), and the caller makes drafts of
// them, which are written with the other changes. (Drone Configurator handed them to its review; its store is not here.)
import { Button, type Column, DataTable, Select, TextInput, Toggle } from '@flight-deck/design'
import {
  type CompareFilter,
  type CompareRow,
  type CompareSide,
  type Metadata,
  type ParamEntry,
  type VehicleInfo,
  compareNames,
  compareValues,
  copyable,
  countsOf,
  defaultsSide,
  groupOf,
  isSide,
  listParams,
  rowShows,
  sideOfText,
} from '@flight-deck/param-metadata'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { noteText, otherVehicleText, reasonText } from '../../lib/paramWords'
import { type CompareCells, cellsOf, compareSummary, sourceWords } from '../../lib/reviewWords'

/** What the vehicle is compared with: the text of a file, or the firmware's defaults. */
export type CompareWith = { kind: 'file', text: string } | { kind: 'defaults', defaults: ReadonlyMap<string, number> }

/** A row as the table has it: the comparison's row, its cells in words, and whether it can be copied. */
interface Shown extends CompareCells {
  /** The comparison's row. */
  row: CompareRow
  /** Whether it can be copied across. */
  copyable: boolean
}

const props = withDefaults(defineProps<{
  /** What the vehicle is compared with. */
  other: CompareWith
  /** The vehicle's parameters. */
  params: readonly ParamEntry[]
  /** What the metadata says of them (empty: none loaded). */
  metadata?: Metadata
  /** The connected vehicle, if known (a snapshot of another type says so; a line for another component is not copied). */
  vehicle?: VehicleInfo | undefined
}>(), { metadata: () => new Map(), vehicle: undefined })

const emit = defineEmits<{
  /** The ticked rows, with the values to copy across: the caller makes drafts of them. */
  stage: [changes: { id: string, to: number }[]]
  /** Close was pressed. */
  close: []
}>()

const { t } = useI18n()
const parsed = computed(() => (props.other.kind === 'file'
  ? sideOfText(props.other.text, props.vehicle)
  : defaultsSide(props.other.defaults)))
const side = computed<CompareSide | null>(() => (isSide(parsed.value) ? parsed.value : null))
const failure = computed(() => (isSide(parsed.value) ? '' : t('forms.compare.failed', { reason: reasonText(parsed.value, t) })))
const words = computed(() => (side.value ? sourceWords(side.value.source, t) : null))
const heading = computed(() => (words.value
  ? t('forms.compare.heading', { source: words.value.heading })
  : t('forms.compare.title')))
const compared = computed(() => (side.value
  ? compareValues(side.value.wanted, listParams(props.params), { metadata: props.metadata })
  : []))
const counts = computed(() => countsOf(compared.value))
const rows = computed<Shown[]>(() => compared.value.map(row => ({
  row,
  copyable: copyable(row),
  ...cellsOf(row, props.metadata.get(row.id), t),
})))
const groups = computed(() => [
  { value: '', label: t('forms.compare.allGroups') },
  ...[...new Set(compared.value.map(row => groupOf(row.id)))].sort(compareNames).map(id => ({ value: id, label: id })),
])
const filter = ref<CompareFilter>({ onlyDifferences: true, group: '', search: '' })
const picked = ref<string[]>([])
// Another file is another comparison: nothing is ticked, and only the differences show.
watch(() => props.other, () => {
  picked.value = []
  filter.value = { onlyDifferences: true, group: '', search: '' }
})

/**
 * Ticks a row, or takes its tick away.
 *
 * @param id the parameter
 */
function toggle(id: string): void {
  picked.value = picked.value.includes(id) ? picked.value.filter(one => one !== id) : [...picked.value, id]
}

const pickedText = computed(() => (picked.value.length > 0
  ? t('forms.compare.picked', { count: picked.value.length })
  : t('forms.compare.pickSome')))

/** Says the ticked rows that can be copied, with the values to copy. */
function stage(): void {
  const chosen = compared.value.filter(row => picked.value.includes(row.id) && copyable(row))
  emit('stage', chosen.map(row => ({ id: row.id, to: row.change?.to ?? 0 })))
}

/**
 * The description of a parameter in the metadata ('' for none), which the search also looks in.
 *
 * @param id the parameter
 * @returns the description
 */
const describe = (id: string): string => props.metadata.get(id)?.description ?? ''
const shows = computed(() => {
  const now = filter.value

  return (one: Shown) => rowShows(one.row, now, describe)
})

const columns = computed<Column<Shown>[]>(() => [
  {
    id: 'copy', header: t('forms.compare.column.copy'), width: 72, sortable: false, resizable: false,
    value: one => Number(one.copyable),
  },
  { id: 'name', header: t('forms.params.column.name'), width: 220, rowHeader: true, sortable: true, value: one => one.row.id },
  { id: 'vehicle', header: t('forms.import.column.vehicle'), width: 200, sortable: false, value: one => one.vehicle },
  { id: 'other', header: words.value?.column ?? '', width: 200, sortable: false, value: one => one.other },
  { id: 'status', header: t('forms.compare.column.status'), width: 320, sortable: true, value: one => one.status },
])

/**
 * What names a row.
 *
 * @param one the row
 * @returns its parameter's id
 */
const rowKey = (one: Shown) => one.row.id

/**
 * A row's class: a reason or a warning is marked (and said in words).
 *
 * @param one the row
 * @returns the class
 */
const rowClass = (one: Shown) => (one.tone === 'warn' ? 'warn' : undefined)

/**
 * A row's attributes, for the page and its tests to find it by.
 *
 * @param one the row
 * @returns the attributes
 */
const rowAttrs = (one: Shown) => ({ 'data-id': one.row.id, 'data-status': one.row.status })
</script>
