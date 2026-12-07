<template>
  <section class="said">
    <div class="actions">
      <CommandButton
        command="can.look" :label="t(looking ? 'can.lookNot' : 'can.look')" icon-position="none"
      />
    </div>
    <template v-if="looking">
      <TextInput v-model="search" :placeholder="t('can.search')" :aria-label="t('can.search')" />
      <details v-for="m in shown" :key="`${m.source}.${m.id}`" :data-can-message="`${m.source}.${m.id}`">
        <summary>{{ t('can.message', { node: m.source, name: m.name, rate: m.rate.toFixed(0), count: m.count }) }}</summary>
        <dl>
          <template v-for="([name, value], i) in m.fields" :key="i">
            <dt>{{ name }}</dt>
            <dd>{{ value }}</dd>
          </template>
        </dl>
      </details>
    </template>
    <template v-if="logs.length > 0">
      <h3>{{ t('can.logged') }}</h3>
      <ul class="logs" data-testid="can-logs">
        <li v-for="(log, i) in logs" :key="logs.length - i">
          {{ t('can.log', { ...log, level: t(`can.levels.${log.level}`) }) }}
        </li>
      </ul>
    </template>
  </section>
</template>

<script setup lang="ts">
// Mission Planner's DroneCAN Inspector: what is said on the bus, message by message; and what its nodes log.
import { TextInput } from '@flight-deck/design'
import { fuzzyCost } from '@flight-deck/fuzzy'
import { CommandButton, useCommandRunner } from '@flight-deck/ui-commands'
import { computed, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'

const { t } = useI18n()
const run = useCommandRunner()
const { logs, looking, messages } = useTools().can
const search = ref('')
const shown = computed(() => messages.value.filter(m => fuzzyCost(search.value, `${m.source} ${m.name}`) !== null))

onBeforeUnmount(() => {
  if (looking.value) {
    void run('can.look')
  }
})
</script>

<style lang="postcss" scoped>
.said {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

dl {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 0 var(--space-4);
  margin: 0 0 0 var(--space-5);
  font-family: var(--font-mono);
}

dd {
  margin: 0;
  overflow-wrap: anywhere;
}

.logs {
  max-height: 240px;
  padding: 0;
  margin: 0;
  overflow: auto;
  list-style: none;
}
</style>
