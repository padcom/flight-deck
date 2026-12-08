<template>
  <ConfigPage :page="form" :title="title">
    <component :is="extra" v-if="extra" v-bind="extraProps" />
    <ParamLines v-if="lines && lines.length > 0" :lines="lines" />
    <template v-if="lines" #form="{ rows, change, settle }">
      <MoreParams
        :rows="rest(rows)" @change="change" @keep="id => settle(id, 'keep')" @take="id => settle(id, 'take')"
      />
    </template>
  </ConfigPage>
</template>

<script setup lang="ts">
// A page with something of its own over its parameters: all of them, or, where Mission Planner has few (lines.ts), those, and the
// others when they are asked for.
import type { FormRow } from '@flight-deck/ui-forms'
import { type Component, computed } from 'vue'
import { useParams } from '../backend/params'
import ConfigPage from './ConfigPage.vue'
import MoreParams from './MoreParams.vue'
import ParamLines from './ParamLines.vue'
import type { PageDescriptor } from './descriptor'
import { pageForm } from './forms'
import { LINES } from './lines'

const props = defineProps<{
  /** Its title. */
  title: string
  /** The page. */
  page: string
  /** Mission Planner's name of it. */
  screen: string
  /** What is over the form. */
  extra?: Component
  /** Its props. */
  extraProps?: Record<string, unknown>
}>()

const params = useParams()
const form = computed<PageDescriptor>(() => pageForm(props.page, props.screen, params)
  ?? { screen: props.screen, items: [], actions: [] })
const lines = computed(() => LINES[props.page])

/**
 * The rows that are not shown already.
 *
 * @param rows the page's rows
 * @returns the others
 */
function rest(rows: readonly FormRow[]): FormRow[] {
  const shown = new Set(lines.value?.flatMap(({ names }) => names))

  return rows.filter(row => !shown.has(row.id ?? ''))
}
</script>
