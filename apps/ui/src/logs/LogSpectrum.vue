<template>
  <section class="spectrum" :aria-label="t('logs.tab.spectrum')">
    <p class="note">{{ t('logs.spectrumHelp') }}</p>
    <div class="options">
      <label>{{ t('logs.fft.view') }} <Select v-model="view" :options="views" data-testid="fft-view" /></label>
      <label>{{ t('logs.fft.size') }} <Select v-model="size" :options="sizes" data-testid="fft-size" /></label>
      <Checkbox v-model="decibels">{{ t('logs.fft.decibels') }}</Checkbox>
    </div>
    <figure v-for="one in drawn" :key="one.expression" :data-spectrum="one.expression">
      <figcaption>{{ t('logs.spectrumOf', { expression: one.expression, peaks: one.peaks }) }}</figcaption>
      <svg viewBox="0 0 1000 100" preserveAspectRatio="none" role="img" :aria-label="one.expression">
        <polyline :points="one.points" />
      </svg>
      <div class="axis"><span>0 Hz</span><span>{{ t('logs.hz', { hz: one.most.toFixed(0) }) }}</span></div>
    </figure>
    <figure v-for="{ expression, result } in spectrograms" :key="expression" :data-spectrogram="expression">
      <figcaption>{{ t('logs.spectrogramOf', { expression, hz: result.most.toFixed(0) }) }}</figcaption>
      <LogSpectrogram :of="result" :decibels="decibels" :label="expression" />
      <div class="axis">
        <span>{{ t('logs.seconds', { s: result.from.toFixed(0) }) }}</span>
        <span>{{ t('logs.seconds', { s: result.to.toFixed(0) }) }}</span>
      </div>
    </figure>
    <p v-for="one in failed" :key="one.expression">{{ one.expression }}: {{ t(one.reasonKey) }}</p>
  </section>
</template>

<script setup lang="ts">
// How strong each frequency is in the graphs (Mission Planner's FFT and its spectrogram): where, and when, the vehicle shakes.
import type { LogSpectrogram as Spectrogram, LogSpectrum as Spectrum } from '@flight-deck/contract'
import { Checkbox, Select } from '@flight-deck/design'
import { computed, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'
import LogSpectrogram from './LogSpectrogram.vue'
import { curveOf, peaksOf } from './peaks'

const { t } = useI18n()
const { logs } = useTools()
const results = shallowRef<{ expression: string, result: Spectrogram | Spectrum }[]>([])
const view = ref('spectrum')
const size = ref('1024')
const decibels = ref(true)
const views = ['spectrum', 'spectrogram'].map(value => ({ value, label: t(`logs.fft.${value}`) }))
const sizes = ['256', '512', '1024', '2048', '4096', '8192'].map(value => ({ value, label: value }))

/**
 * A spectrum as it is drawn.
 *
 * @param expression what it is of
 * @param of the spectrum
 * @param of.hz its frequencies
 * @param of.values how strong each is
 * @returns the drawing
 */
function drawing(expression: string, of: { hz: Float64Array, values: Float64Array }) {
  const { hz, values } = of
  const peaks = peaksOf(hz, values, 3).map(at => t('logs.hz', { hz: at.toFixed(2) })).join(', ')

  return { expression, most: hz.at(-1)!, points: curveOf(hz, values, decibels.value), peaks }
}

const drawn = computed(() => results.value.flatMap(({ expression, result }) => (
  result.ok && 'hz' in result ? [drawing(expression, result)] : [])))
const spectrograms = computed(() => results.value.flatMap(({ expression, result }) => (
  result.ok && 'columns' in result ? [{ expression, result }] : [])))
const failed = computed(() => results.value.flatMap(({ expression, result }) => (
  result.ok ? [] : [{ expression, reasonKey: result.reasonKey }])))

watch([logs.graphs, logs.shown, view, size], async (asked, _, onCleanup) => {
  let late = false
  onCleanup(() => {
    late = true
  })
  const [graphs, , how, most] = asked
  const take = how === 'spectrum' ? logs.spectrum : logs.spectrogram
  const all = await Promise.all(graphs.map(async ({ expression }) => (
    { expression, result: await take(expression, Number(most)) })))
  if (!late) {
    results.value = all
  }
}, { immediate: true })
</script>

<style lang="postcss" scoped>
.spectrum {
  padding: var(--space-3);
  overflow: auto;
}

.options {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-4);
  align-items: center;
  margin-bottom: var(--space-3);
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
