<template>
  <section class="sensors" :aria-label="t('tools.tab.sensors')" data-testid="sensors">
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
      <dl>
        <div v-for="[name, value, unit] in one.fields" :key="name"><dt>{{ name }}</dt><dd>{{ value }} {{ unit }}</dd></div>
      </dl>
    </section>
  </section>
</template>

<script setup lang="ts">
// Mission Planner's EKF, vibration and raw sensor windows.
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'
import { CLIPPING, EKF, RAW, VIBRATION, barsOf } from './sensors'

const { t } = useI18n()
const { link } = useTools()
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

dl {
  columns: 220px auto;
  margin: 0;
}

dl div {
  display: flex;
  justify-content: space-between;
}

dd {
  margin: 0;
  font-family: var(--font-mono);
}
</style>
