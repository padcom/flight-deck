<template>
  <section class="param-table-sample">
    <h3>{{ t('samples.params.title') }}</h3>
    <p class="muted">{{ t('samples.params.note') }}</p>
    <div class="params-layout param-table-sample-frame">
      <ParamGroups
        v-model:group="group"
        v-model:group-by="groupBy"
        v-model:query="query"
        :params="params"
        :metadata="DEMO_METADATA"
        :view="view"
        :favourites="favourites"
        :recent="recent"
        @leave="table?.focus()"
      />
      <div class="params">
        <div class="toolbar">
          <ParamFilter v-model="query" :navigate="key => table?.move(key) ?? false" @open="table?.focus()" />
          <ParamFilters v-model:modified-only="modifiedOnly" v-model:view="view" modified-available view-available />
          <SnapshotToolbar
            :params="params"
            :vehicle="DEMO_VEHICLE"
            defaults-available
            @save="saved"
            @load="other = null; loaded = DEMO_FILE"
            @compare="loaded = null; other = { kind: 'file', text: DEMO_FILE }"
            @compare-defaults="loaded = null; other = { kind: 'defaults', defaults: DEMO_DEFAULTS }"
          />
        </div>
        <ParamTable
          ref="table"
          v-model:selected="selected"
          v-model:query="query"
          v-model:group="group"
          v-model:group-by="groupBy"
          v-model:view="view"
          v-model:modified-only="modifiedOnly"
          :params="params"
          :metadata="DEMO_METADATA"
          :facts="facts"
          :defaults="DEMO_DEFAULTS"
          :initial="initial"
          :favourites="favourites"
          :recent="recent"
          @star="star"
          @use="use"
          @open="editor?.focus()"
          @reset="reset"
        />
      </div>
      <div class="detail">
        <ParamEditor
          ref="editor"
          :param="chosen"
          :facts="selected === null ? undefined : facts[selected]"
          :params="params"
          :metadata="DEMO_METADATA"
          :group-by="groupBy"
          :initial="initial"
          @draft="draft"
          @keep="answer($event, true)"
          @take="answer($event, false)"
          @select="selected = $event"
          @back="table?.focus()"
        >
          <StagedChanges :facts="facts" @select="selected = $event" @discard="discard" @write="write" />
        </ParamEditor>
      </div>
    </div>
    <p class="muted" aria-live="polite">{{ savedSaid }}</p>
    <SnapshotImport
      v-if="loaded !== null"
      :text="loaded"
      :params="params"
      :metadata="DEMO_METADATA"
      :vehicle="DEMO_VEHICLE"
      @stage="stage"
      @close="loaded = null"
    />
    <ParamCompare
      v-if="other !== null"
      :other="other"
      :params="params"
      :metadata="DEMO_METADATA"
      :vehicle="DEMO_VEHICLE"
      @stage="stage"
      @close="other = null"
    />
  </section>
</template>

<script setup lang="ts">
// The full parameter list of @flight-deck/ui-forms (Mission Planner's Full Parameter List) over some forty made-up parameters:
// the groups, the search and the filters, the list, the selected parameter with its description and the changes to write, and
// the files (save, load and review, compare with a file or the defaults). The sample holds what an app holds: the facts of each
// parameter (a write the pretend vehicle reads back at once), the favourites and the recently used, and the values at download.
// The files are a built-in text: an app shows the file dialogs.
import { type FieldFacts, type GroupBy, type ResetTarget, type View, initialOf, listParams } from '@flight-deck/param-metadata'
import {
  type CompareWith,
  ParamCompare,
  ParamEditor,
  ParamFilter,
  ParamFilters,
  ParamGroups,
  ParamTable,
  SnapshotImport,
  SnapshotToolbar,
  StagedChanges,
} from '@flight-deck/ui-forms'
import { computed, ref, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { answered, drafted, written } from './demoParams'
import { DEMO_DEFAULTS, DEMO_FILE, DEMO_LIST, DEMO_METADATA, DEMO_VEHICLE } from './demoParamList'
import './samples.css'

const { t } = useI18n()
const table = useTemplateRef<InstanceType<typeof ParamTable>>('table')
const editor = useTemplateRef<InstanceType<typeof ParamEditor>>('editor')

/**
 * The facts of a parameter with no draft.
 *
 * @param vehicle the vehicle's value
 * @returns the facts
 */
const idle = (vehicle: number): FieldFacts => ({ vehicle, draft: null, basis: undefined, write: 'idle' })

const facts = ref<Record<string, FieldFacts>>(Object.fromEntries(DEMO_LIST.map(param => [param.name, idle(param.value)])))
// The vehicle's parameters are what it holds now: the values it read back after a write.
const params = computed(() => DEMO_LIST.map(param => ({
  ...param,
  value: Number(facts.value[param.name]?.vehicle ?? param.value),
})))
const initial = initialOf(listParams(DEMO_LIST), Date.now())
const selected = ref<string | null>(null)
const query = ref('')
const group = ref('')
const groupBy = ref<GroupBy>('name')
const view = ref<View>('full')
const modifiedOnly = ref(false)
const favourites = ref<string[]>(['RTL_ALT', 'BATT_LOW_VOLT'])
const recent = ref<string[]>([])
const loaded = ref<string | null>(null)
const other = ref<CompareWith | null>(null)
const savedSaid = ref('')
const chosen = computed(() => params.value.find(param => param.name === selected.value) ?? null)

/**
 * Changes the facts of one parameter.
 *
 * @param id the parameter
 * @param change what becomes of its facts
 */
function update(id: string, change: (old: FieldFacts) => FieldFacts): void {
  const old = facts.value[id]
  if (old !== undefined) {
    facts.value = { ...facts.value, [id]: change(old) }
  }
}

/**
 * A draft of a parameter.
 *
 * @param id the parameter
 * @param value the new value
 */
function draft(id: string, value: number): void {
  update(id, old => drafted(old, value))
}

/**
 * A conflict was answered.
 *
 * @param id the parameter
 * @param keep whether the draft is kept
 */
function answer(id: string, keep: boolean): void {
  update(id, old => answered(old, keep))
}

/**
 * A change was taken out of the list: its draft is dropped.
 *
 * @param id the parameter
 */
function discard(id: string): void {
  update(id, old => ({ ...old, draft: null, basis: undefined, write: 'idle' }))
}

/**
 * Write was pressed: the pretend vehicle takes the drafts and reads them back.
 *
 * @param ids the parameters to write
 */
function write(ids: string[]): void {
  ids.forEach(id => update(id, written))
}

/**
 * The reset to the initial values, or the changes taken from a file: drafts, written when Write is pressed.
 *
 * @param changes the values
 */
function stage(changes: readonly { id: string, to: number }[]): void {
  changes.forEach(change => draft(change.id, change.to))
}

/**
 * The reset to the initial values.
 *
 * @param targets the parameters and their initial values
 */
function reset(targets: ResetTarget[]): void {
  stage(targets)
}

/**
 * A star was pressed: the parameter is added to or taken from the favourites.
 *
 * @param id the parameter
 */
function star(id: string): void {
  const had = favourites.value.includes(id)
  favourites.value = had ? favourites.value.filter(one => one !== id) : [...favourites.value, id]
}

/**
 * A parameter was used: it goes to the top of the recently used (ten at most).
 *
 * @param id the parameter
 */
function use(id: string): void {
  recent.value = [id, ...recent.value.filter(one => one !== id)].slice(0, 10)
}

/**
 * A file to save: an app shows the dialog and writes the text; the sample says what it would write.
 *
 * @param file the name and the text
 * @param file.name the file's name
 * @param file.text its text
 */
function saved(file: { name: string, text: string }): void {
  savedSaid.value = t('samples.params.saved', { name: file.name, lines: file.text.trimEnd().split('\n').length })
}
</script>
