<template>
  <section v-if="picks.length > 0" class="field-graph" :aria-label="t('inspector.graph')" data-testid="field-graph">
    <div class="chips">
      <button v-for="(pick, i) in picks" :key="pick.label + pick.key"
        type="button" class="chip" :style="{ borderColor: colourOf(i) }"
        :aria-label="t('flight.tuning.remove', { name: pick.label })" @click="picks = picks.filter(one => one !== pick)"
      >
        {{ pick.label }} ×
      </button>
    </div>
    <LiveChart :key="names.join()" class="chart" :series="series" :names="names" />
  </section>
</template>

<script setup lang="ts">
// Fields of the link's messages over the last minute.
import { computed, defineAsyncComponent, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'
import { type Series, withValues } from '../flight/tuning'
import { colourOf } from '../logs/colours'
import { type Pick, fieldValue } from './fieldGraph'

/** (Only when it is shown: it brings the library that draws the graphs.) */
const LiveChart = defineAsyncComponent(() => import('../flight/LiveChart.vue'))

/** How long is shown (s). */
const KEEP = 60

const picks = defineModel<Pick[]>({ required: true })
const { t } = useI18n()
const { link } = useTools()
const series = shallowRef<Series>([[]])
const names = computed(() => picks.value.map(({ label }) => label))

watch(picks, () => {
  series.value = [[]]
})
watch(link.messages, messages => {
  series.value = withValues(series.value, picks.value.map(pick => fieldValue(messages, pick)), performance.now() / 1000, KEEP)
})
</script>

<style lang="postcss" scoped>
.field-graph {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--color-bg);
}

.chips {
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
  height: 300px;
}
</style>
