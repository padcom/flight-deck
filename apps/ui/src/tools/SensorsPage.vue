<template>
  <section class="sensors" :aria-label="t('tools.tab.sensors')" data-testid="sensors">
    <div class="actions">
      <CommandButton command="sensors.record" icon-position="none" />
      <CommandButton command="sensors.save" icon-position="none" />
      <span role="status">{{ recorded === null ? '' : t('sensors.recorded', { count: recorded.length }) }}</span>
    </div>
    <FieldGraph v-model="picks" />
    <section v-if="flags.length > 0" data-group="flags">
      <h3>{{ t('sensors.flags') }}</h3>
      <ul class="flags">
        <li v-for="flag in flags" :key="flag.id" :data-flag="flag.id" :class="{ on: flag.on, bad: flag.bad }">
          {{ t('sensors.flag', { name: t(`sensors.ekfFlags.${flag.id}`), on: t(flag.on ? 'sensors.yes' : 'sensors.no') }) }}
        </li>
      </ul>
    </section>
    <section v-for="group in groups" :key="group.id" :data-group="group.id">
      <h3>{{ t(`sensors.${group.id}`) }}</h3>
      <p v-if="group.bars.length === 0" class="note">{{ t('sensors.silent') }}</p>
      <div v-for="bar in group.bars" :key="bar.name" class="bar" :data-standing="bar.standing">
        <span>{{ bar.name }}</span>
        <div class="track"><div class="fill" :style="{ width: `${bar.part * 100}%` }" /></div>
        <span>{{ t('sensors.value', { value: bar.value, standing: t(`sensors.${bar.standing}`) }) }}</span>
      </div>
    </section>
    <section v-for="one in raw" :key="`${one.system}.${one.component}.${one.name}`">
      <h3>{{ one.name }}</h3>
      <FieldList v-model="picks" :message="one" />
    </section>
  </section>
</template>

<script setup lang="ts">
// Mission Planner's EKF, vibration and raw sensor windows.
import { CommandButton } from '@flight-deck/ui-commands'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'
import type { Pick } from './fieldGraph'
import FieldGraph from './FieldGraph.vue'
import FieldList from './FieldList.vue'
import { CLIPPING, EKF, RAW, VIBRATION, barsOf, flagsOf } from './sensors'

const { t } = useI18n()
const { link } = useTools()
const { recorded } = link
const picks = ref<Pick[]>([])
const flags = computed(() => flagsOf(link.messages.value))
const groups = computed(() => Object.entries({ ekf: EKF, vibration: VIBRATION, clipping: CLIPPING })
  .map(([id, drawn]) => ({ id, bars: barsOf(link.messages.value, drawn) })))
const raw = computed(() => link.messages.value.filter(({ name }) => RAW.includes(name)))

onMounted(() => link.look(true))
onBeforeUnmount(() => link.look(false))
</script>

<style lang="postcss" scoped>
.sensors {
  display: grid;
  gap: var(--space-4);
  max-width: 900px;
  padding: var(--space-4);
}

.note {
  color: var(--color-text-muted);
}

.bar {
  display: grid;
  grid-template-columns: 14em 1fr 10em;
  gap: var(--space-3);
  align-items: center;
  min-height: 32px;
}

.track {
  height: 14px;
  background: var(--color-surface);
}

.fill {
  height: 100%;
  background: #62e3a6;
}

[data-standing='doubtful'] .fill {
  background: #ffd166;
}

[data-standing='bad'] .fill {
  background: #ff6b6b;
}

.actions {
  display: flex;
  gap: var(--space-3);
  align-items: center;
}

.flags {
  columns: 260px auto;
  padding: 0;
  margin: 0;
  list-style: none;
}

.flags li {
  color: var(--color-text-muted);
}

.flags .on {
  color: #62e3a6;
}

.flags .bad {
  color: #ff6b6b;
}
</style>
