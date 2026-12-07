<template>
  <section ref="root" class="full-params params-layout" :aria-label="title" data-screen="ConfigRawParams">
    <ParamGroups
      v-model:group="group"
      v-model:group-by="groupBy"
      v-model:query="query"
      :params="entries"
      :metadata="metadata"
      :view="view"
      :favourites="favourites"
      :recent="recent"
      @leave="go('list')"
    />
    <div class="params">
      <div class="toolbar">
        <ParamFilter ref="filter" v-model="query" :navigate="key => table?.move(key) ?? false" @open="go('list')">
          <CommandButton command="params.download" icon-position="left" icon-only />
        </ParamFilter>
        <ParamFilters
          v-model:modified-only="modifiedOnly"
          v-model:view="view"
          :modified-available="defaults !== null"
          :view-available="props.view === undefined && metadata.size > 0"
        />
        <SnapshotToolbar
          :params="entries"
          :vehicle="vehicleInfo"
          :defaults-available="defaults !== null"
          :disabled="!connected"
          @save="file => run('params.save', { format: file.format })"
          @load="run('params.load')"
          @compare="run('params.compare')"
          @compare-defaults="run('params.compareDefaults')"
        />
        <CommandButton command="vehicle.resetParams" icon-position="none" />
      </div>
      <!-- A file under review, or a comparison, above the list (the list stays, to look a parameter up). -->
      <SnapshotImport
        v-if="review?.kind === 'load'"
        :text="review.text"
        :params="entries"
        :metadata="metadata"
        :vehicle="vehicleInfo"
        @stage="stage"
        @close="review = null"
      />
      <ParamCompare
        v-if="review?.kind === 'compare'"
        :other="review.other"
        :params="entries"
        :metadata="metadata"
        :vehicle="vehicleInfo"
        @stage="stage"
        @close="review = null"
      />
      <ParamTable
        ref="table"
        v-model:selected="selected"
        v-model:query="query"
        v-model:group="group"
        v-model:group-by="groupBy"
        v-model:view="view"
        v-model:modified-only="modifiedOnly"
        :params="entries"
        :metadata="metadata"
        :facts="facts"
        :defaults="defaults"
        :initial="params.initial.value"
        :favourites="favourites"
        :recent="recent"
        :list="list"
        @star="paramList.star"
        @use="paramList.use"
        @open="go('editor')"
        @reset="stage"
      />
    </div>
    <div class="detail">
      <ParamEditor
        ref="editor"
        :param="chosen"
        :facts="selected === null ? undefined : params.facts(selected)"
        :params="entries"
        :metadata="metadata"
        :group-by="groupBy"
        :initial="params.initial.value"
        :rejection="selected === null ? undefined : rejections[selected]"
        :disabled="!connected"
        @draft="(name, value) => params.draft(name, value)"
        @keep="name => params.settle(name, 'keep')"
        @take="name => params.settle(name, 'take')"
        @select="name => selected = name"
        @back="go('list')"
      >
        <StagedChanges
          :facts="facts"
          :rejections="rejections"
          :disabled="!connected"
          @select="name => selected = name"
          @discard="name => run('params.discard', { name })"
          @write="run('params.write')"
          @empty="go('editor')"
        />
      </ParamEditor>
    </div>
  </section>
</template>

<script setup lang="ts">
// Mission Planner's Full Parameter List (ConfigRawParams), and its Standard and Advanced Params (filtered views of the same
// list here: `view` fixes the view): ui-forms' list over the parameter store. The groups, the search with the filters and the
// files, the list (only the rows in view drawn), and the selected parameter with the changes to write. The values, drafts,
// writes, initial values and definitions are the store's; the selection, the search, the group, the kept view, grouping,
// favourites and recently used are the list's state (paramList.ts). What the person does to the vehicle's values is a draft;
// writing, discarding, the files and the focus keys are commands. The page fills the Config area, and each pane scrolls alone.
import type { Pane } from './paramList'
import type { GroupBy, View } from '@flight-deck/param-metadata'
import { CommandButton, useCommandRunner } from '@flight-deck/ui-commands'
import {
  ParamCompare, ParamEditor, ParamFilter, ParamFilters, ParamGroups, ParamTable, SnapshotImport, SnapshotToolbar, StagedChanges,
} from '@flight-deck/ui-forms'
import { computed, onBeforeUnmount, onMounted, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { listEntries, useParams } from '../backend/params'
import { useVehicle } from '../backend/vehicle'
import { editedFacts, listStateOf, rejectionWords, useParamList } from './paramList'
import { panesOf } from './panes'
import { vehicleInfoOf } from './vehicleInfo'

const props = defineProps<{
  /** The page's title. */
  title: string
  /** The view the page shows, fixed (Standard Params); else the person chooses it, and it is kept. */
  view?: View
}>()

const { t } = useI18n()
const run = useCommandRunner()
const params = useParams()
const vehicle = useVehicle()
const paramList = useParamList()
const { selected, query, group, modifiedOnly, favourites, recent, review } = paramList
const root = useTemplateRef<HTMLElement>('root')
const filter = useTemplateRef<InstanceType<typeof ParamFilter>>('filter')
const table = useTemplateRef<InstanceType<typeof ParamTable>>('table')
const editor = useTemplateRef<InstanceType<typeof ParamEditor>>('editor')

const view = computed<View>({
  get: () => props.view ?? paramList.view.value,
  set: value => {
    paramList.view.value = props.view === undefined ? value : paramList.view.value
  },
})
const groupBy = computed<GroupBy>({ get: () => paramList.groupBy.value, set: value => { paramList.groupBy.value = value } })
const entries = computed(() => listEntries(params.values.value))
const metadata = computed(() => (params.metadata.value.kind === 'ready' ? params.metadata.value.metadata : new Map()))
const defaults = computed(() => params.defaults.value)
const facts = computed(() => editedFacts(params))
const rejections = computed(() => rejectionWords(params, (key, words) => t(key, words)))
const list = computed(() => listStateOf(params.state.value))
const connected = computed(() => vehicle.link.value.kind === 'connected')
const vehicleInfo = computed(() => vehicleInfoOf(vehicle.link.value, vehicle.state.value))
const chosen = computed(() => entries.value.find(entry => entry.name === selected.value) ?? null)

/**
 * Gives a pane the focus, through its command.
 *
 * @param pane the pane
 */
function go(pane: Pane): void {
  void run('params.focus', { pane })
}

/**
 * Changes taken from a file, a comparison or a reset: drafts, written when Write is pressed.
 *
 * @param changes the parameters and their new values
 */
function stage(changes: readonly { id: string, to: number }[]): void {
  changes.forEach(change => params.draft(change.id, change.to))
}

const panes = panesOf({
  root: () => root.value, filter: () => filter.value, table: () => table.value, editor: () => editor.value,
})

onMounted(() => {
  paramList.panes.value = panes
  const wanted = paramList.wanted.value
  paramList.wanted.value = null

  if (wanted !== null) {
    panes.focus(wanted)
  }
})

onBeforeUnmount(() => {
  paramList.panes.value = null
})
</script>

<style lang="postcss" scoped>
.full-params {
  flex: 1 1 auto;
  min-height: 0;
}

.full-params :deep(.params > .review),
.full-params :deep(.params > .compare) {
  flex: none;
  max-height: 55%;
  overflow: auto;
}
</style>
