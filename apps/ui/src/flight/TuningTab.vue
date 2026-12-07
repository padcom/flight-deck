<template>
  <div class="tuning">
    <form class="bar" @submit.prevent>
      <Select :model-value="''" :options="options"
        :aria-label="t('flight.tuning.add')" data-testid="tuning-add" @update:model-value="add" />
      <button
        v-for="(field, i) in fields" :key="field.id" type="button" class="chip" :style="{ borderColor: colourOf(i) }"
        :aria-label="t('flight.tuning.remove', { name: nameOf(field) })" @click="run('tuning.toggle', { field: field.id })"
      >
        {{ nameOf(field) }} ×
      </button>
    </form>
    <LiveChart v-if="fields.length > 0" :key="fields.map(({ id }) => id).join()" class="chart"
      :series="series" :names="fields.map(nameOf)" />
    <p v-else class="empty">{{ t('flight.tuning.none') }}</p>
  </div>
</template>

<script setup lang="ts">
// The Tuning view, Mission Planner's graph of values as they come: those the user chooses, over the last minute.
import { Select } from '@flight-deck/design'
import { useCommandRunner } from '@flight-deck/ui-commands'
import { computed, defineAsyncComponent, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useVehicle } from '../backend/vehicle'
import { colourOf } from '../logs/colours'
import { type QuickField, fieldsOf, quickField } from './fields'
import { useQuick } from './quick'
import { type Series, withMoment } from './tuning'

/** (Only when it is shown: it brings the library that draws the graphs.) */
const LiveChart = defineAsyncComponent(() => import('./LiveChart.vue'))

/** How long is shown (s). */
const KEEP = 60

const { t } = useI18n()
const run = useCommandRunner()
const { state } = useVehicle()
const { tuning } = useQuick()
const series = shallowRef<Series>([[]])
const fields = computed(() => tuning.value.flatMap(id => quickField(id) ?? []))
/**
 * What a value is called.
 *
 * @param field the value
 * @returns its name
 */
function nameOf(field: QuickField): string {
  return t(field.labelKey, { number: field.number })
}

const options = computed(() => [
  { value: '', label: t('flight.tuning.add') },
  ...fieldsOf(state.value).filter(({ id }) => !tuning.value.includes(id))
    .map(field => ({ value: field.id, label: nameOf(field) })),
])

/**
 * Draws a value too.
 *
 * @param id the value
 */
function add(id: unknown): void {
  if (id !== '') {
    void run('tuning.toggle', { field: String(id) })
  }
}

watch(fields, () => {
  series.value = [[]]
})
watch(state, now => {
  series.value = withMoment(series.value, fields.value, { state: now, time: performance.now() / 1000, keep: KEEP })
})
</script>

<style lang="postcss" scoped>
.tuning {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  height: 100%;
  min-height: 260px;
  padding: var(--space-2);
}

.bar {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.chip {
  min-height: 44px;
  color: inherit;
  cursor: pointer;
  background: none;
  border: 2px solid;
  border-radius: var(--radius-sm);
}

.chart {
  flex: 1;
  min-height: 200px;
}

.empty {
  color: var(--color-text-muted);
}
</style>
