<template>
  <details v-if="count > 0" class="more" :open="open" data-testid="more-params">
    <summary>{{ t('setup.more', { n: count }) }}</summary>
    <CompactForm
      :rows="rows"
      @change="(id, value) => emit('change', id, value)" @keep="id => emit('keep', id)" @take="id => emit('take', id)"
    />
  </details>
</template>

<script setup lang="ts">
// The parameters of a page that Mission Planner does not show there: closed until they are asked for.
import type { FormRow } from '@flight-deck/ui-forms'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import CompactForm from './CompactForm.vue'

const props = defineProps<{
  /** The rows. */
  rows: readonly FormRow[]
  /** Whether they are shown at first. */
  open?: boolean
}>()

const emit = defineEmits<{
  /** A field was changed: its parameter and the value. */
  change: [id: string, value: number]
  /** The draft is kept over what the vehicle changed. */
  keep: [id: string]
  /** The vehicle's new value is taken. */
  take: [id: string]
}>()

const { t } = useI18n()
const count = computed(() => props.rows.filter(row => row.kind === 'param').length)
</script>

<style lang="postcss" scoped>
.more summary {
  padding: var(--space-1) 0;
  cursor: pointer;
}
</style>
