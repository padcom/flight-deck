<template>
  <section class="vehicle-logs">
    <div class="bar">
      <CommandButton command="logs.list" icon-position="none" />
      <CommandButton command="logs.saveTicked" icon-position="none" />
      <CommandButton command="logs.stop" icon-position="none" />
      <CommandButton command="logs.erase" icon-position="none" />
    </div>
    <ProgressBar
      v-if="logs.progress.value" :label="t('logs.downloading', { id: logs.progress.value.id })"
      :value="logs.progress.value.bytes" :max="Math.max(1, logs.progress.value.size)"
    />
    <p v-if="logs.there.value?.length === 0">{{ t('logs.noneThere') }}</p>
    <label v-if="logs.there.value?.length" data-testid="tick-all">
      <input type="checkbox" :checked="all" @change="tickAll"> {{ t('logs.all') }}
    </label>
    <ul class="list">
      <li v-for="log in logs.there.value ?? []" :key="log.id" :data-vehicle-log="log.id">
        <label><input v-model="logs.ticked.value" type="checkbox" :value="log.id"> {{ t('logs.number', { id: log.id }) }}</label>
        <span>{{ t('logs.size', { size: (log.size / 1e6).toFixed(2) }) }}</span>
        <span>{{ log.time === 0 ? '' : new Date(log.time * 1000).toLocaleString('en-GB') }}</span>
        <CommandButton command="logs.save" :args="{ id: log.id }" icon-position="none" />
        <CommandButton command="logs.open" :args="{ id: log.id }" icon-position="none" />
      </li>
    </ul>
    <div class="bar">
      <CommandButton command="replay.list" icon-position="none" />
      <CommandButton command="replay.open" icon-position="none" />
    </div>
    <TextInput v-if="recordings?.length" v-model="query" :placeholder="t('replay.search')" :aria-label="t('replay.search')" />
    <p v-if="recordings?.length === 0">{{ t('replay.noneHere') }}</p>
    <ul class="list">
      <li v-for="one in found" :key="one.name" :data-recording="one.name">
        <span class="wide">{{ one.name }}</span>
        <span>{{ new Date(one.time).toLocaleString('en-GB') }}</span>
        <span>{{ t('logs.size', { size: (one.size / 1e6).toFixed(2) }) }}</span>
        <span>{{ lengthOf(one.seconds) }}</span>
        <span>{{ kindOf(one.vehicle) }}</span>
        <CommandButton command="replay.look" :args="{ name: one.name }" icon-position="none" />
        <CommandButton v-if="/tlog$/iu.test(one.name)" command="replay.start" :args="{ name: one.name }" icon-position="none" />
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
// The logs on the vehicle, and the recordings of links on this computer.
import { ProgressBar, TextInput } from '@flight-deck/design'
import { fuzzyCost } from '@flight-deck/fuzzy'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'

const { t, te } = useI18n()
const { logs, replay: { recordings } } = useTools()
const query = ref('')
const found = computed(() => (recordings.value ?? []).filter(({ name }) => fuzzyCost(query.value.trim(), name) !== null))
const ids = computed(() => (logs.there.value ?? []).map(log => log.id))
const all = computed(() => ids.value.every(id => logs.ticked.value.includes(id)))

/**
 * How long a recording is.
 *
 * @param seconds how long, if it is known
 * @returns the words
 */
function lengthOf(seconds: number | null): string {
  return seconds === null ? '' : t('logs.length', { minutes: Math.floor(seconds / 60), seconds: Math.floor(seconds % 60) })
}

/**
 * The kind of vehicle of a recording.
 *
 * @param type its MAV_TYPE, if it is known
 * @returns the words
 */
function kindOf(type: number | null): string {
  return type !== null && te(`replay.kind.${type}`) ? t(`replay.kind.${type}`) : ''
}

/** Ticks all the logs, or none. */
function tickAll(): void {
  logs.ticked.value = all.value ? [] : ids.value
}
</script>

<style lang="postcss" scoped>
.vehicle-logs {
  display: grid;
  gap: var(--space-3);
  align-content: start;
  padding: var(--space-3);
}

.bar {
  display: flex;
  gap: var(--space-2);
}

.list {
  padding: 0;
  margin: 0;
  list-style: none;
}

.list li {
  display: grid;
  grid-template-columns: 6em 8em 1fr auto auto;
  gap: var(--space-2);
  align-items: center;
  padding: var(--space-1) 0;
  border-bottom: 1px solid var(--color-border);
}
.wide {
  grid-column: 1 / span 2;
}
</style>
