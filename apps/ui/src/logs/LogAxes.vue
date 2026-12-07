<template>
  <div class="log-axes" role="group" :aria-label="t('logs.axes')">
    <label v-for="(graph, i) in graphs" :key="graph.expression">
      <span :style="{ color: colourOf(i) }">{{ graph.expression }}</span>
      <Select
        :model-value="axes.get(graph.expression) ?? 'own'" :options="options" :data-log-axis="graph.expression"
        @update:model-value="axis => run('log.axis', { expression: graph.expression, axis })"
      />
    </label>
  </div>
</template>

<script setup lang="ts">
// Which axis each graph of a log has: that of its unit, or one chosen for it.
import { Select } from '@flight-deck/design'
import { useCommandRunner } from '@flight-deck/ui-commands'
import { useI18n } from 'vue-i18n'
import type { Axis, Graph } from '../backend/logs'
import { colourOf } from './colours'

defineProps<{
  /** The graphs. */
  graphs: readonly Graph[]
  /** The axes chosen. */
  axes: ReadonlyMap<string, Axis>
}>()

const { t } = useI18n()
const run = useCommandRunner()
const options = ['own', 'left', 'right'].map(value => ({ value, label: t(`logs.axis.${value}`) }))
</script>

<style lang="postcss" scoped>
.log-axes {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-4);
  padding: 0 var(--space-3);
}

label {
  display: flex;
  gap: var(--space-2);
  align-items: center;
  max-width: 100%;
}

span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
