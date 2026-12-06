<template>
  <SegmentedControl
    v-if="available"
    v-model="view"
    class="param-view"
    :label="t('forms.params.view.label')"
    :options="options"
  />
</template>

<script setup lang="ts">
// The choice between the standard parameters and all of them, when the loaded metadata says which are which (the caller says
// whether it does: param-metadata's `hasUsers`), from Drone Configurator (MIT). The choice is the caller's (`v-model`).
import { SegmentedControl } from '@flight-deck/design'
import type { View } from '@flight-deck/param-metadata'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

defineProps<{
  /** Whether the metadata tells the standard parameters from the others. */
  available: boolean
}>()

/** Standard or Full. */
const view = defineModel<View>({ default: 'full' })

const { t } = useI18n()
const options = computed(() => [
  { value: 'standard' as const, label: t('forms.params.view.standard') },
  { value: 'full' as const, label: t('forms.params.view.full') },
])
</script>
