<template>
  <section class="log-pictures" :aria-label="t('logs.tab.pictures')">
    <p class="note">{{ t('pictures.help') }}</p>
    <div class="actions">
      <CommandButton command="pictures.choose" look="primary" icon-position="none" />
      <span data-testid="pictures-count">{{ t('pictures.count', { count: pictures.length }) }}</span>
    </div>
    <p v-if="ways.length === 0" class="note">{{ t('pictures.reason.noWay') }}</p>
    <label v-else class="field">
      <span>{{ t('pictures.by') }}</span>
      <Select :model-value="way" :options="options" data-testid="pictures-by" @update:model-value="by => edit({ by })" />
    </label>
    <template v-if="way === 'time'">
      <label class="field">
        <span>{{ t('pictures.offset') }}</span>
        <NumberInput :model-value="form.offset" @update:model-value="offset => edit({ offset: offset ?? 0 })" />
      </label>
      <p class="note">{{ t('pictures.times', times) }}</p>
    </template>
    <template v-else-if="way !== ''">
      <label v-for="name in ENDS" :key="name" class="field">
        <span>{{ t(`pictures.${name}`) }}</span>
        <NumberInput
          :model-value="form[name]" @update:model-value="value => edit({ [name]: numberFor(name, value ?? 0) })"
        />
      </label>
    </template>
    <label v-if="gps.length > 1" class="field">
      <span>{{ t('pictures.gps') }}</span>
      <Select :model-value="form.gps" :options="sources" @update:model-value="of => edit({ gps: String(of) })" />
    </label>
    <div class="actions">
      <CommandButton command="pictures.find" icon-position="none" />
      <CommandButton command="pictures.save" icon-position="none" />
      <CommandButton command="pictures.show" icon-position="none" />
      <span v-if="saving !== null" role="status">{{ t('pictures.savingNow', { done: saving, count: pictures.length }) }}</span>
    </div>
    <table v-if="places !== null" data-testid="pictures">
      <thead><tr><th v-for="name in HEADS" :key="name" scope="col">{{ t(`pictures.${name}`) }}</th></tr></thead>
      <tbody>
        <tr v-for="(one, i) in pictures" :key="i">
          <td>{{ one.file.name }}</td>
          <template v-if="places[i]">
            <td>{{ places[i].lat.toFixed(7) }}</td>
            <td>{{ places[i].lon.toFixed(7) }}</td>
            <td>{{ places[i].alt.toFixed(1) }}</td>
          </template>
          <td v-else colspan="3" class="bad">{{ t('pictures.unknown') }}</td>
        </tr>
      </tbody>
    </table>
  </section>
</template>

<script setup lang="ts">
// The pictures a flight took (Mission Planner's Geo Reference Images): where each was taken, by the log.
import { NumberInput, Select } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'

const HEADS = ['name', 'lat', 'lon', 'alt'] as const
const ENDS = ['skip', 'drop', 'delay'] as const
const { t } = useI18n()
const { logs: { log }, pictures: store } = useTools()
const { pictures, form, ways, gps, way, places, saving, edit } = store
const options = computed(() => ways.value.map(value => ({
  value, label: value === 'time' ? t('pictures.byTime') : t('pictures.byCamera', { table: value }),
})))

/**
 * A time as text.
 *
 * @param seconds since 1970
 * @returns the text
 */
function textOf(seconds: number): string {
  return Number.isFinite(seconds) ? new Date(seconds * 1000).toISOString().slice(0, 19).replace('T', ' ') : '—'
}

const sources = computed(() => ['', ...gps.value].map(value => ({ value, label: value || t('pictures.gpsBest') })))

/**
 * A number of the form.
 *
 * @param name which
 * @param value what was typed
 * @returns a whole number, not below 0 but for the delay
 */
function numberFor(name: typeof ENDS[number], value: number): number {
  return Math.trunc(name === 'delay' ? value : Math.max(0, value))
}

const times = computed(() => {
  const taken = pictures.value.flatMap(one => one.taken ?? [])
  const { beginsAt, seconds } = { beginsAt: Number.NaN, seconds: 0, ...log.value }
  const begin = beginsAt ?? Number.NaN

  return {
    first: textOf(Math.min(...taken)), last: textOf(Math.max(...taken)), from: textOf(begin), to: textOf(begin + seconds),
  }
})
</script>

<style lang="postcss" scoped>
.log-pictures {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  align-items: flex-start;
  padding: var(--space-3);
}

.actions,
.field {
  display: flex;
  gap: var(--space-3);
  align-items: center;
}

.field > span {
  min-width: 16rem;
}

.note {
  max-width: 45rem;
  color: var(--color-text-muted);
}

.bad {
  color: var(--color-error);
}

th,
td {
  padding: var(--space-1) var(--space-3) var(--space-1) 0;
  text-align: left;
}
</style>
