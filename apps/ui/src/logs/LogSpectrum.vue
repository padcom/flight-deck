<template>
  <section class="spectrum" :aria-label="t('logs.tab.spectrum')">
    <p class="note">{{ t('logs.spectrumHelp') }}</p>
    <figure v-for="one in drawn" :key="one.expression" :data-spectrum="one.expression">
      <figcaption>{{ t('logs.spectrumOf', { expression: one.expression, peaks: one.peaks }) }}</figcaption>
      <svg viewBox="0 0 1000 100" preserveAspectRatio="none" role="img" :aria-label="one.expression">
        <polyline :points="one.points" />
      </svg>
      <div class="axis"><span>0 Hz</span><span>{{ t('logs.hz', { hz: one.most.toFixed(0) }) }}</span></div>
    </figure>
    <p v-for="one in failed" :key="one.expression">{{ one.expression }}: {{ t(one.reasonKey) }}</p>
  </section>
</template>

<script setup lang="ts">
// How strong each frequency is in the graphs (Mission Planner's FFT): where the vehicle shakes.
import { computed, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'
import { peaksOf } from './peaks'

const { t } = useI18n()
const { logs } = useTools()
const results = shallowRef<{ expression: string, result: Awaited<ReturnType<typeof logs.spectrum>> }[]>([])

/**
 * A spectrum as it is drawn.
 *
 * @param expression what it is of
 * @param of the spectrum
 * @param of.hz its frequencies
 * @param of.values how strong each is
 * @returns its line, and where it is strongest
 */
function drawing(expression: string, of: { hz: Float64Array, values: Float64Array }) {
  const { hz, values } = of
  const [most, tall] = [hz.at(-1)!, Math.max(1e-9, ...values)]
  const points = [...hz].map((at, i) => `${(at / most * 1000).toFixed(1)},${(98 - values[i]! / tall * 95).toFixed(1)}`).join(' ')

  return { expression, most, points, peaks: peaksOf(hz, values, 3).map(at => t('logs.hz', { hz: at.toFixed(2) })).join(', ') }
}

const drawn = computed(() => results.value.flatMap(({ expression, result }) => (
  result.ok ? [drawing(expression, result)] : [])))
const failed = computed(() => results.value.flatMap(({ expression, result }) => (
  result.ok ? [] : [{ expression, reasonKey: result.reasonKey }])))

watch([logs.graphs, logs.shown], async ([graphs]) => {
  const all = await Promise.all(graphs.map(async ({ expression }) => ({ expression, result: await logs.spectrum(expression) })))
  if (logs.graphs.value === graphs) {
    results.value = all
  }
}, { immediate: true })
</script>

<style lang="postcss" scoped>
.spectrum {
  padding: var(--space-3);
  overflow: auto;
}

.note {
  color: var(--color-text-muted);
}

figure {
  margin: 0 0 var(--space-4);
}

svg {
  width: 100%;
  height: 180px;
  background: var(--color-surface);
}

polyline {
  fill: none;
  stroke: #4cc9f0;
  stroke-width: 1.5;
  vector-effect: non-scaling-stroke;
}

.axis {
  display: flex;
  justify-content: space-between;
}
</style>
