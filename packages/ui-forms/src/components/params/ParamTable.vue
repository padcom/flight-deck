<template>
  <div ref="scroller" class="param-scroll" @scroll.passive="onScroll">
    <!-- One tab stop for the whole list: the table takes the focus, and the selected row is the one it points to
         (aria-activedescendant), so that the rows that are not drawn need no tab stop. The keys are in onKey. -->
    <table
      v-if="visible.length > 0"
      ref="table"
      class="param-list"
      role="grid"
      tabindex="0"
      :class="{ described: meaning }"
      :aria-label="t('forms.params.list')"
      :aria-rowcount="visible.length + 1"
      :aria-activedescendant="activeRow"
      @mousedown="onPress"
      @focus="onFocus"
      @keydown="onKey"
    >
      <!-- The layout is fixed, from the widths of the widest name (and, with metadata, the widest value), in the mono face so
           that a character is a `ch`: the browser does not measure the text of the rows to lay the table out. The last column
           is what is left (the value without metadata, the description with it). -->
      <colgroup>
        <col v-if="own" class="col-star">
        <col class="col-name" :style="{ width: `calc(${widths.name}ch + var(--cell-padding))` }">
        <col v-if="meaning" class="col-value" :style="{ width: `calc(${widths.value}ch + var(--cell-padding))` }">
        <col v-if="meaning" class="col-said" :style="{ width: `calc(${widths.said}ch + var(--cell-padding))` }">
        <col>
      </colgroup>
      <thead>
        <tr aria-rowindex="1">
          <th v-if="own" scope="col" class="star">
            <span class="visually-hidden">{{ t('forms.params.favourites.column') }}</span>
          </th>
          <th scope="col">{{ t('forms.params.column.name') }}</th>
          <th scope="col" class="num">{{ t('forms.params.column.value') }}</th>
          <!-- What follows the number (its name or its unit) is still the value. -->
          <td v-if="meaning" class="said" />
          <th v-if="meaning" scope="col">{{ t('forms.params.column.meaning') }}</th>
        </tr>
      </thead>
      <!-- Only the rows in view (and a few more each side) are in the page: a list of a vehicle's 1400 parameters, with a
           description each, is some 4000 cells. A spacer row of the height of the rows that are not drawn keeps the scroll bar
           true. -->
      <tbody>
        <tr v-if="from > 0" class="spacer" aria-hidden="true">
          <td :colspan="columns" :style="{ height: `${from * ROW_PX}px` }" />
        </tr>
        <tr
          v-for="(row, i) in shown"
          :id="rowId(row.param.id)"
          :key="row.param.id"
          :data-id="row.param.id"
          :aria-rowindex="from + i + 2"
          :aria-selected="row.param.id === selected ? 'true' : 'false'"
          :class="{ selected: row.param.id === selected }"
          @click="onRowClick(row.param.id)"
        >
          <!-- The star: not a stop of the Tab key (the list is one), and it does not select the row. The key `*` does the same
               for the selected row. -->
          <td v-if="own" class="star">
            <button
              type="button"
              tabindex="-1"
              :aria-pressed="starred.has(row.param.id) ? 'true' : 'false'"
              :aria-label="t('forms.params.favourites.star', { id: row.param.id })"
              @click.stop="star(row.param.id)"
            >
              <Icon name="star" />
            </button>
          </td>
          <th scope="row" class="name">
            <span class="prefix"><Marked :text="row.name.prefix" :tokens="tokens" /></span>
            <Marked :text="row.name.rest" :tokens="tokens" />
          </th>
          <!-- A value that is not the initial one, or a draft that is not written yet, has a mark that is not only a colour:
               heavier, and words (a tooltip, and a description for a screen reader: the text of the cell stays the number). -->
          <td
            class="num"
            :class="{ changed: row.changedText !== undefined, draft: row.draft }"
            :title="row.changedText"
            :aria-description="row.changedText"
          >{{ numberText(row.value) }}</td>
          <td v-if="meaning" class="said" :title="row.said || undefined">{{ row.said }}</td>
          <td v-if="meaning" class="meaning" :title="row.title || undefined">
            <span v-if="row.hit?.reason === 'close'" class="why">{{ t('forms.params.closeMatch') }}</span>
            <Marked :text="row.shownMeaning" :tokens="tokens" />
            <!-- A result found by the everyday words says which of them, after what the metadata says. -->
            <span v-if="row.hit?.also" class="also">
              <span v-if="row.shownMeaning" aria-hidden="true"> · </span>
              <Marked :text="t('forms.params.also', { words: row.hit.also })" :tokens="tokens" />
            </span>
          </td>
        </tr>
        <tr v-if="to < visible.length" class="spacer" aria-hidden="true">
          <td :colspan="columns" :style="{ height: `${(visible.length - to) * ROW_PX}px` }" />
        </tr>
      </tbody>
    </table>
    <EmptyState v-else-if="params.length === 0" :title="t('forms.params.empty.title')" :help="t(emptyHelp)" />
    <!-- "Modified from default" hides every match (of the search, or of the group): said, with the way to turn it off. -->
    <EmptyState v-else-if="hiddenByModified" :title="modifiedTitle" :help="t('forms.params.modified.hiddenHelp')">
      <Button class="show-unmodified" @click="modifiedOnly = false">{{ t('forms.params.modified.showAll') }}</Button>
    </EmptyState>
    <!-- A group whose parameters are all advanced, in Standard: said, with the way to see them. -->
    <EmptyState v-else-if="hiddenByView" :title="t('forms.params.view.hiddenTitle')" :help="t('forms.params.view.hiddenHelp')">
      <Button class="show-full" @click="view = 'full'">{{ t('forms.params.view.showFull') }}</Button>
    </EmptyState>
    <EmptyState v-else :title="t(empty.title)" :help="t(empty.help)">
      <Button class="clear-search" @click="clear">{{ t('forms.params.noMatch.clear') }}</Button>
    </EmptyState>
  </div>
  <div class="list-footer">
    <p class="list-status muted">{{ status }}</p>
    <!-- When the initial values were taken, so that "changed" always says what it is changed from. -->
    <p v-if="initial" class="list-status muted initial-status">
      {{ t('forms.params.initial.footer', { time: timeOf(initial.at) }) }}
    </p>
    <!-- Makes a draft of the initial value of every parameter that has changed since: nothing is written until Write. -->
    <Button v-if="initial" class="reset-all" :disabled="!canReset" :title="resetAllHelp" @click="emit('reset', targets)">
      {{ t('forms.params.initial.resetAll', { count: targets.length }) }}
    </Button>
  </div>
  <!-- Said politely when the selection moves (Up and Down in the search move it with the focus staying there, so nothing else
       says which parameter it is now on). Always in the page, so that what is put in it is read out. -->
  <p class="visually-hidden selection-status" role="status">{{ selectionText }}</p>
  <!-- What was done to the favourites, said politely: the star key leaves the focus on the table. Always in the page. -->
  <p class="visually-hidden favourite-status" role="status">{{ favouriteSaid }}</p>
</template>

<script setup lang="ts">
// The parameters, one row each: the name (its group part dimmed), the value, and, when metadata is loaded, the value's name or
// unit and what the parameter means: Mission
// Planner's Full Parameter List, as Drone Configurator draws it (components/params/ParamTable.vue, MIT). The header stays while
// the rows scroll, and only the rows in view are drawn (the design's rowWindow). The line below the table says how many there are
// and how many are shown. A list with nothing to show says why and offers the way out.
//
// It holds nothing: the parameters, their metadata, their facts (a draft is shown in place of the vehicle's value, marked), the
// firmware's defaults, the initial values, the favourites and the recently used come in as props; the search, the group, the
// grouping, the view, "Modified from default" and the selected parameter are the caller's (`v-model:…`); what the person does
// goes out as events (`star`, `use`, `open`, `reset`). Drone Configurator's store, settings and toasts are not here.
import { useEventListener, useRafFn, useResizeObserver } from '@vueuse/core'
import { Button, EmptyState, Icon, type Viewport, movedRow, pageRows, scrollToRow, windowOf } from '@flight-deck/design'
import {
  FAVOURITES_GROUP,
  type FieldFacts,
  type GroupBy,
  type Initial,
  type ListParam,
  type Metadata,
  type ParamEntry,
  type ParamMeta,
  RECENT_GROUP,
  type ResetTarget,
  type SearchHit,
  type SearchIndex,
  type View,
  changedIds,
  effectiveGroup,
  groupingFor,
  indexFor,
  inViewOf,
  isBookkeeping,
  isOwnGroup,
  listParams,
  modifiedIds,
  resetTargets,
  search,
  numberText,
  splitName,
  tokensOf,
  visibleParams,
} from '@flight-deck/param-metadata'
import { computed, nextTick, onActivated, onMounted, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { type ListState, listStatusText } from '../../lib/paramListText'
import Marked from './Marked.vue'
import { valueWords } from '../../lib/valueWords'

const props = withDefaults(defineProps<{
  /** The vehicle's parameters, in its order. */
  params: readonly ParamEntry[]
  /** What the metadata says of them (empty: none loaded; the Meaning column is there with it). */
  metadata?: Metadata
  /** The facts of each parameter, by name: a draft is shown in place of the vehicle's value. */
  facts?: Readonly<Record<string, FieldFacts>>
  /** The firmware's defaults, by name (null: not known, and "Modified from default" lists nothing). */
  defaults?: ReadonlyMap<string, number> | null
  /** The values at the last complete download (null: none), what "changed" and the reset are measured against. */
  initial?: Initial | null
  /** The starred parameters, of every vehicle. */
  favourites?: readonly string[]
  /** The recently used parameters, newest first. */
  recent?: readonly string[]
  /** Whether the user's own groups and the star are there. */
  own?: boolean
  /** The everyday words of the parameters, by name, that the search also finds them by. */
  words?: Readonly<Record<string, string>>
  /** How the download of the list stands. */
  list?: ListState
  /** The indexes that never arrived, for an incomplete list. */
  missing?: readonly number[]
  /** Nothing can be reset now (no vehicle, a write or a download under way). */
  disabled?: boolean
}>(), {
  metadata: () => new Map(),
  facts: () => ({}),
  defaults: null,
  initial: null,
  favourites: () => [],
  recent: () => [],
  own: true,
  words: () => ({}),
  list: 'complete',
  missing: () => [],
  disabled: false,
})

const emit = defineEmits<{
  /** The star of a parameter was pressed (or `*` with it selected): the caller stars it, or takes its star away. */
  star: [id: string]
  /** A parameter was clicked or opened: one of the recently used. */
  use: [id: string]
  /** Enter in the list: the caller gives the value field the focus. */
  open: [id: string]
  /** "Reset N changed to initial values": the caller makes a draft of each. */
  reset: [targets: ResetTarget[]]
}>()

/** The selected parameter (null: none). */
const selected = defineModel<string | null>('selected', { default: null })

/** What is searched for. */
const query = defineModel<string>('query', { default: '' })

/** The chosen group ('' for all). */
const group = defineModel<string>('group', { default: '' })

/** How the groups are made. */
const groupBy = defineModel<GroupBy>('groupBy', { default: 'name' })

/** Standard or Full. */
const view = defineModel<View>('view', { default: 'full' })

/** "Modified from default". */
const modifiedOnly = defineModel<boolean>('modifiedOnly', { default: false })

const { t } = useI18n()
const uid = useId()
/** The height of a row, in px (the rows are all the same: the stylesheet gives them 44). */
const ROW_PX = 44
const all = computed(() => listParams(props.params, props.defaults))
const byId = computed(() => new Map(all.value.map(param => [param.id, param])))
const grouping = computed(() => groupingFor(groupBy.value, props.metadata))
const scope = computed(() => (props.own ? effectiveGroup(all.value, group.value, grouping.value) : ''))
const starred = computed(() => new Set(props.favourites))
const listed = computed(() => inViewOf(all.value, props.metadata, view.value))
const favouriteSaid = ref('')

/**
 * The id of a row in the page.
 *
 * @param id the parameter
 * @returns the row's id
 */
const rowId = (id: string): string => `${uid}-row-${id}`

/**
 * Stars a parameter, or takes its star away (the caller keeps the list), and says so politely.
 *
 * @param id the parameter
 */
function star(id: string): void {
  favouriteSaid.value = t(starred.value.has(id) ? 'forms.params.favourites.removed' : 'forms.params.favourites.added', { id })
  emit('star', id)
}

/**
 * The parameters of a list of names that the vehicle has, in the list's order.
 *
 * @param names the names
 * @returns the parameters
 */
const onVehicleOf = (names: readonly string[]): ListParam[] => names
  .map(name => byId.value.get(name))
  .filter(param => param !== undefined)

const inGroup = computed(() => {
  const own: Record<string, () => ListParam[]> = {
    [FAVOURITES_GROUP]: () => all.value.filter(param => starred.value.has(param.id)),
    [RECENT_GROUP]: () => onVehicleOf(props.recent),
  }

  return own[scope.value]?.() ?? visibleParams(listed.value, '', scope.value, grouping.value)
})
const tokens = computed(() => tokensOf(query.value))
let index: SearchIndex | null = null

/**
 * The index of the search, made again only when the names, the metadata or the everyday words change.
 *
 * @returns the index
 */
function indexNow(): SearchIndex {
  index = indexFor(index, all.value.map(param => param.id), props.metadata, props.words)

  return index
}

const hits = computed(() => (tokens.value.length === 0 ? null : search(indexNow(), query.value)))
// What is listed before "Modified from default": the results of the search (over every parameter, whatever the group and the
// view), or the chosen group.
const unfiltered = computed(() => (hits.value ? onVehicleOf(hits.value.map(hit => hit.id)) : inGroup.value))
const modified = computed(() => modifiedIds(all.value, props.defaults))
const modifiedOn = computed(() => modifiedOnly.value && props.defaults !== null)
const visible = computed(() => (modifiedOn.value
  ? unfiltered.value.filter(param => modified.value.has(param.id))
  : unfiltered.value))
const hiddenByModified = computed(() => modifiedOn.value && unfiltered.value.length > 0)
const modifiedTitle = computed(() => (hits.value
  ? t('forms.params.modified.noMatch', { query: query.value.trim() })
  : t('forms.params.modified.noneHere')))
// What an empty list of the user's own groups says (none starred, none used), else that nothing matches.
const OWN_EMPTY: Record<string, { title: string, help: string }> = {
  [FAVOURITES_GROUP]: { title: 'forms.params.favourites.emptyTitle', help: 'forms.params.favourites.emptyHelp' },
  [RECENT_GROUP]: { title: 'forms.params.recent.emptyTitle', help: 'forms.params.recent.emptyHelp' },
}
const NO_MATCH = { title: 'forms.params.noMatch.title', help: 'forms.params.noMatch.help' }
const empty = computed(() => (hits.value ? NO_MATCH : OWN_EMPTY[scope.value] ?? NO_MATCH))
// Nothing to list in the chosen group, and Standard is why (the group has parameters, all of them advanced; no search is typed).
const hiddenByView = computed(() => [
  view.value === 'standard',
  !isOwnGroup(scope.value),
  query.value.trim() === '',
  visibleParams(all.value, '', scope.value, grouping.value).length > 0,
].every(Boolean))
const meaning = computed(() => props.metadata.size > 0)
const columns = computed(() => (meaning.value ? 4 : 2) + (props.own ? 1 : 0))
// The most characters there is room for after a number: a longer name of a value is cut short (its whole text is the title).
const SAID_MOST = 16

/**
 * What follows a value: its name, or its unit.
 *
 * @param id the parameter
 * @param value the value
 * @returns the words, '' for none
 */
const saidOf = (id: string, value: number): string => valueWords(props.metadata.get(id), value)

// The widest name and the widest value of the whole list (not only of what is shown, so that the columns do not move with the
// search or the scroll), in characters; the header's own words are the least a column has.
const widths = computed(() => ({
  name: all.value.reduce((widest, param) => Math.max(widest, param.id.length), 'NAME'.length),
  value: all.value.reduce((widest, param) => Math.max(widest, numberText(param.value).length), 'VALUE'.length + 1),
  said: Math.min(SAID_MOST, all.value.reduce((widest, param) => Math.max(widest, saidOf(param.id, param.value).length), 0)),
}))
// What an empty list says to do, by how the download stands: nothing yet (connect), on its way, or failed.
const EMPTY_HELP: Record<string, string> = { loading: 'forms.params.empty.loading', failed: 'forms.params.empty.failed' }
const emptyHelp = computed(() => EMPTY_HELP[props.list] ?? 'forms.params.empty.none')
const changed = computed(() => changedIds(all.value, props.initial))

/**
 * The initial value of a parameter that is not at it, for the mark of a changed row.
 *
 * @param id the parameter
 * @returns its initial value, or undefined when it has not changed (or has none)
 */
const initialValueOf = (id: string): number | undefined => (changed.value.has(id) ? props.initial?.values.get(id) : undefined)

/**
 * The draft of a parameter that is not written yet, if it has one.
 *
 * @param param the parameter
 * @returns the draft, or undefined
 */
function draftOf(param: ListParam): number | undefined {
  const draft = props.facts[param.id]?.draft ?? param.value

  return Object.is(draft, param.value) ? undefined : draft
}

/**
 * The words for a value that is a draft, or not its initial one (its tooltip, and what a screen reader is told).
 *
 * @param param the parameter
 * @param draft its draft, if any
 * @returns the words, or undefined
 */
function changedText(param: ListParam, draft: number | undefined): string | undefined {
  if (draft !== undefined) {
    return t('forms.params.draftMark', { vehicle: numberText(param.value) })
  }
  const initial = initialValueOf(param.id)

  return initial === undefined ? undefined : t('forms.params.initial.changedFrom', { initial: numberText(initial) })
}

// Why each parameter is a result of the search (none without one).
const why = computed(() => new Map((hits.value ?? []).map(hit => [hit.id, hit])))

/**
 * What the metadata says a parameter is: in a few words, and in full (the few words when it has no more).
 *
 * @param meta what the metadata says of it, if anything
 * @returns the short and the long description ('' for none)
 */
function textsOf(meta: ParamMeta | undefined): [string, string] {
  const { description = '', longDescription = description } = meta ?? {}

  return [description, longDescription]
}

/**
 * What the Meaning cell shows. A result that is there by its description shows the piece of it that has the words, not the
 * start of it; the tooltip is then the whole description.
 *
 * @param id the parameter
 * @param hit why it is a result of the search, if it is one
 * @returns the text and the tooltip
 */
function meaningOf(id: string, hit: SearchHit | undefined): { shownMeaning: string, title: string } {
  const [description, long] = textsOf(props.metadata.get(id))
  const piece = hit?.snippet

  return piece ? { shownMeaning: piece, title: long } : { shownMeaning: description, title: description }
}

/**
 * A row as it is drawn: made only for the rows in view.
 *
 * @param param the parameter
 * @returns the row
 */
function drawnRow(param: ListParam) {
  const hit = why.value.get(param.id)
  const draft = draftOf(param)
  const value = draft ?? param.value

  return {
    param,
    name: splitName(param.id),
    ...meaningOf(param.id, hit),
    hit,
    value,
    said: saidOf(param.id, value),
    draft: draft !== undefined,
    changedText: changedText(param, draft),
  }
}

// Which rows are drawn: from where the scroll box is scrolled to and how tall it is.
const scroller = ref<HTMLElement | null>(null)
const table = ref<HTMLElement | null>(null)
const scrolled = ref(0)
const height = ref(0)
const rowWindow = computed(() => windowOf(visible.value.length, scrolled.value, height.value, ROW_PX))
const from = computed(() => rowWindow.value.from)
const to = computed(() => rowWindow.value.to)
const shown = computed(() => visible.value.slice(from.value, to.value).map(drawnRow))

/** Reads where the scroll box is scrolled to, and how tall it is. */
function measure(): void {
  const box = scroller.value
  if (box) {
    scrolled.value = box.scrollTop
    height.value = box.clientHeight
  }
}

// The selected row, by its place in the list (-1: none, or it is filtered out).
const selectedAt = computed(() => visible.value.findIndex(param => param.id === selected.value))
// What the polite status says: which parameter the selection is on, and where. Made when the selected parameter changes, not
// when the list does (the region would speak at every key typed in the search).
const selectionText = ref('')

/**
 * What the status says of the selected parameter: its name and place, and the value it changed from when it is not at its
 * initial one.
 *
 * @returns the words, or an empty string when nothing is selected in this list
 */
function selectionOf(): string {
  const id = selected.value ?? ''
  const initial = initialValueOf(id)
  const said = { id, position: selectedAt.value + 1, total: visible.value.length }

  if (selectedAt.value < 0) {
    return ''
  }

  return initial === undefined
    ? t('forms.params.selection', said)
    : t('forms.params.selectionChanged', { ...said, initial: numberText(initial) })
}

// The row that a new list selected by itself (a search typed, a group, a view): the status does not speak it.
let selectedByList = ''
watch(selected, () => {
  if (selected.value !== selectedByList) {
    selectionText.value = selectionOf()
  }
}, { immediate: true })
const drawn = computed(() => selectedAt.value >= from.value && selectedAt.value < to.value)
const activeRow = computed(() => (drawn.value && selected.value !== null ? rowId(selected.value) : undefined))

/**
 * Where a scroll box is, and how big what it holds is.
 *
 * @param box the scroll box
 * @returns the position, the height, the height of the header and of a row
 */
function viewport(box: HTMLElement): Viewport {
  const header = box.querySelector('thead')?.offsetHeight ?? 0

  return { scrolled: box.scrollTop, height: box.clientHeight, header, rowPx: ROW_PX }
}

/**
 * Scrolls the list just far enough that a row is in view, also one that is not drawn.
 *
 * @param at the place of the row in the list
 */
function reveal(at: number): void {
  const box = scroller.value
  // A box that is not laid out (hidden) has no height to scroll by.
  if (box && box.clientHeight > 0) {
    const top = scrollToRow(at, viewport(box))
    if (box.scrollTop !== top) {
      box.scrollTop = top
    }
    measure()
  }
}

/**
 * Selects the row at a place in the list, and shows it.
 *
 * @param at the place
 */
function selectAt(at: number): void {
  const param = visible.value[at]
  if (param) {
    selected.value = param.id
    reveal(at)
  }
}

// A press of the mouse on a row focuses the table, and is a choice of that row, not of the first one.
let pressed = false

/** The mouse is down on the list: the focus it brings is not a keyboard's. */
function onPress(): void {
  pressed = true
}

useEventListener('mouseup', () => {
  pressed = false
})

/** The list takes the focus with nothing selected (or the selected one filtered out): the first row is selected. */
function onFocus(): void {
  if (!pressed && selectedAt.value < 0) {
    selectAt(0)
  }
}

/**
 * Enter in the list: the selected parameter is opened (the caller gives the value field the focus). The repeats of a key held
 * down do nothing.
 *
 * @param event the key press
 */
function openSelected(event: KeyboardEvent): void {
  event.preventDefault()

  if (!event.repeat && selected.value !== null) {
    emit('use', selected.value)
    emit('open', selected.value)
  }
}

/**
 * Moves the selection for a key (the search asks for this too, with the focus staying in it): a row, a page, or an end.
 *
 * @param key the key
 * @returns true if the selection moved, false for a key that moves nothing or a list with no rows
 */
function move(key: string): boolean {
  const page = scroller.value ? pageRows(viewport(scroller.value)) : 1
  const target = movedRow(key, selectedAt.value, visible.value.length, page)
  selectAt(target)

  return target >= 0
}

/**
 * Whether a key press is the key alone (Ctrl, Alt and Meta with a key are other shortcuts).
 *
 * @param event the key press
 * @returns true for the key alone, or with Shift
 */
const isPlain = (event: KeyboardEvent): boolean => !(event.altKey || event.ctrlKey || event.metaKey)

/**
 * `*` stars (or unstars) the selected row.
 *
 * @param event the key press
 * @returns true if the key was `*` and a row is selected
 */
function starKey(event: KeyboardEvent): boolean {
  const id = selected.value
  const starring = props.own && event.key === '*' && id !== null
  if (starring) {
    event.preventDefault()
    star(id)
  }

  return starring
}

/**
 * The keys of the list that do something other than move: Enter opens the selected row (not when it came from a star, which
 * Enter presses), and `*` stars it.
 *
 * @param event the key press
 * @returns true if the key was one of them
 */
function actionKey(event: KeyboardEvent): boolean {
  if (event.key === 'Enter' && (event.target as Element).closest('td.star') === null) {
    openSelected(event)

    return true
  }

  return starKey(event)
}

/**
 * The keys of the list: Up and Down move the selection by a row, Page Up and Page Down by a page, Home and End to the first
 * and the last; Enter opens, `*` stars.
 *
 * @param event the key press
 */
function onKey(event: KeyboardEvent): void {
  if (!isPlain(event) || actionKey(event)) {
    return
  }
  if (move(event.key)) {
    event.preventDefault()
  }
}

// The row that a click selected: it is where the user pressed, so the list is left as it is.
let clicked = ''

/**
 * A row is clicked: it is selected, and the list does not move.
 *
 * @param id the parameter
 */
function onRowClick(id: string): void {
  clicked = selected.value === id ? '' : id
  selected.value = id
  emit('use', id)
}

/** The first row, selected because the list changed: it is in view at the top. */
let fromTop = ''

/** The parameter whose row the list has been scrolled to (or that the user clicked). */
let scrolledTo: string | null = null

/** Scrolls the selected row into view, if the list is laid out. */
function scrollToSelected(): void {
  if ((scroller.value?.clientHeight ?? 0) > 0) {
    reveal(selectedAt.value)
    scrolledTo = selected.value
  }
}

// A parameter that becomes the selected one by another way (the related list, the changes, the arrows in the search) is
// scrolled into view. The focus is not moved.
watch(selected, async () => {
  await nextTick()
  const inView = [clicked, fromTop].includes(selected.value ?? '')
  clicked = ''
  fromTop = ''

  if (inView) {
    scrolledTo = selected.value
  } else if (selectedAt.value >= 0) {
    scrollToSelected()
  }
})

/** A parameter that was selected while the list was not shown is scrolled to when it is. */
async function scrollToSelectedOnShow(): Promise<void> {
  await nextTick()

  if (selected.value !== null && selected.value !== scrolledTo && selectedAt.value >= 0) {
    scrollToSelected()
  }
}

/** Once the status has seen the selection change (in this flush), what the next change is is the user's. */
async function forgetSelectedByList(): Promise<void> {
  await nextTick()
  selectedByList = ''
}

/** The list is scrolled to its top, from where it was last seen to be (nothing is measured). */
function scrollToTop(): void {
  if (scroller.value && scrolled.value !== 0) {
    scroller.value.scrollTop = 0
    scrolled.value = 0
  }
}

/** The list is of another scope: the first row is selected and the list is at the top. */
function toTop(): void {
  const first = visible.value[0]?.id ?? ''
  selectedByList = first
  fromTop = first

  if (first !== '') {
    selected.value = first
  }
  scrollToTop()
  void forgetSelectedByList()
}
// What is searched, which group is chosen, the grouping, the view and the filter: a change of any of them is a new list, from
// its top. The focus stays where it is (the typing in the search goes on).
watch([query, group, view, groupBy, modifiedOn], toTop)

// The scroll is followed once a frame at most.
const { resume: onScroll } = useRafFn(measure, { immediate: false, once: true })
useResizeObserver(scroller, measure)
onMounted(() => {
  measure()
  void scrollToSelectedOnShow()
})
// A list that was kept alive comes back with its scroll box scrolled to wherever the browser put it.
onActivated(() => {
  measure()
  void scrollToSelectedOnShow()
})

const status = computed(() => listStatusText({
  list: props.list,
  total: all.value.length,
  missing: props.missing,
  shown: visible.value.length,
}, t))

/**
 * A time of day as the footer says it: hours, minutes and seconds.
 *
 * @param at the time (ms since the epoch)
 * @returns the text
 */
const timeOf = (at: number): string => new Date(at).toLocaleTimeString('en-GB', { hour12: false })

// "Reset N changed to initial values": every parameter that is not at its initial value, but the vehicle's own bookkeeping.
const targets = computed(() => resetTargets(all.value, props.initial, id => isBookkeeping(id, props.metadata.get(id))))
// In Standard some of them may be hidden by the view: the button's help says so (it acts on all of the changed ones).
const resetAllHelp = computed(() => {
  const shownIds = new Set(listed.value.map(param => param.id))
  const hidden = targets.value.filter(target => !shownIds.has(target.id)).length
  const help = t('forms.params.initial.resetAllHelp')

  return hidden > 0 ? `${help} ${t('forms.params.view.resetHidden', { count: hidden })}` : help
})
const canReset = computed(() => !props.disabled && props.list !== 'loading' && targets.value.length > 0)

/** Takes the search and the group away, so that every parameter is shown again. */
function clear(): void {
  query.value = ''
  group.value = ''
}

/** Gives the list the focus (its selected row, or the first). */
function focus(): void {
  table.value?.focus()
}

defineExpose({
  /** Moves the selection for a key (`ArrowUp`, `ArrowDown`, `PageUp`, `PageDown`, `Home`, `End`); says whether it moved. */
  move,
  /** Gives the list the focus. */
  focus,
})
</script>
