<template>
  <div class="status-tab">
    <TextInput v-model="query" :placeholder="t('flight.status.search')" :aria-label="t('flight.status.search')" />
    <dl class="values" data-testid="status-values">
      <div v-for="row in rows" :key="row.id" class="row" :data-status="row.id">
        <dt>{{ row.label }}</dt>
        <dd>{{ row.text }}</dd>
      </div>
    </dl>
  </div>
</template>

<script setup lang="ts">
// The Status view: every value the vehicle says, found by its name.
import { TextInput } from '@flight-deck/design'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useVehicle } from '../backend/vehicle'
import { usePreferences } from '../preferences'
import { labelled } from '../units'
import { fieldText, fieldsOf } from './fields'

const { t } = useI18n()
const { state } = useVehicle()
const { units } = usePreferences()
const query = ref('')
const named = computed(() => fieldsOf(state.value).map(field => {
  const label = t(field.labelKey, { number: field.number })

  return { field, ...labelled(label, units.value, field.id) }
}))
const rows = computed(() => named.value
  .filter(({ label }) => label.toLowerCase().includes(query.value.trim().toLowerCase()))
  .map(({ field, label, factor }) => ({ id: field.id, label, text: fieldText(field, state.value, factor) })))
</script>

<style lang="postcss" scoped>
.status-tab {
  display: grid;
  gap: var(--space-3);
  padding: var(--space-3);
}

.values {
  columns: 220px auto;
  margin: 0;
}

.row {
  display: flex;
  gap: var(--space-2);
  justify-content: space-between;
  padding: var(--space-1) 0;
  break-inside: avoid;
  border-bottom: 1px solid var(--color-border);
}

dt {
  color: var(--color-text-muted);
}

dd {
  margin: 0;
  font-family: var(--font-mono);
}
</style>
