<template>
  <!-- What narrows the list besides the search: "Modified from default" and the view (Standard or Full), in a panel under one
       button, so that the toolbar stays one row. The button says how many of them are on (a badge, part of its name). -->
  <DropPanel
    class="param-filters"
    icon="sliders"
    :label="t('forms.params.filters.label')"
    :title="t('forms.params.filters.label')"
    :count="on"
  >
    <ModifiedFilter v-model="modifiedOnly" :available="modifiedAvailable" />
    <ParamView v-model="view" :available="viewAvailable" />
  </DropPanel>
</template>

<script setup lang="ts">
// The filters of the parameter list's toolbar, from Drone Configurator (MIT). The choices are the caller's
// (`v-model:modified-only`, `v-model:view`); the caller says which can be used.
import { DropPanel } from '@flight-deck/design'
import type { View } from '@flight-deck/param-metadata'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import ModifiedFilter from './ModifiedFilter.vue'
import ParamView from './ParamView.vue'

const props = defineProps<{
  /** Whether the firmware's defaults are known ("Modified from default" can be used). */
  modifiedAvailable: boolean
  /** Whether the metadata tells the standard parameters from the others (the view can be chosen). */
  viewAvailable: boolean
}>()

/** "Modified from default". */
const modifiedOnly = defineModel<boolean>('modifiedOnly', { default: false })

/** Standard or Full. */
const view = defineModel<View>('view', { default: 'full' })

const { t } = useI18n()
const modifiedOn = computed(() => props.modifiedAvailable && modifiedOnly.value)
const standardOn = computed(() => props.viewAvailable && view.value === 'standard')
const on = computed(() => Number(modifiedOn.value) + Number(standardOn.value))
</script>
