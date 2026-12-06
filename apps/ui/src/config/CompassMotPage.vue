<template>
  <ToolPage :title="title" screen="ConfigCompassMot">
    <Banner tone="error">{{ t('compassmot.warning') }}</Banner>
    <ol class="note">
      <li v-for="step in STEPS" :key="step">{{ t(`compassmot.${step}`) }}</li>
    </ol>
    <div class="actions">
      <CommandButton command="cal.compassmot.start" icon-position="none" />
      <CommandButton command="cal.compassmot.stop" look="primary" icon-position="none" />
    </div>
    <p role="status" data-testid="compassmot-phase" :data-phase="state.phase">{{ t(`compassmot.phase.${state.phase}`) }}</p>
    <template v-if="last !== undefined">
      <p data-testid="compassmot-now">
        {{ t('compassmot.now', {
          throttle: last.throttle.toFixed(1), current: last.current.toFixed(1), interference: last.interference,
        }) }}
      </p>
      <svg class="plot" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" :aria-label="t('compassmot.plot')">
        <circle v-for="(s, i) in state.samples" :key="i" :cx="s.throttle" :cy="100 - Math.min(s.interference, 100)" r="0.8" />
      </svg>
      <p class="note">{{ t('compassmot.plot') }}</p>
      <p class="note" data-testid="compassmot-verdict">{{ t(`compassmot.verdict.${verdict}`, { most }) }}</p>
    </template>
  </ToolPage>
</template>

<script setup lang="ts">
// Mission Planner's Compass/Motor Calib. While it runs the vehicle's motors are armed and follow the throttle stick, and only the
// stop ends it: leaving the page stops it too.
import { Banner } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed, onBeforeUnmount } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'
import ToolPage from './ToolPage.vue'

defineProps<{
  /** Its title. */
  title: string
}>()

const STEPS = ['step1', 'step2', 'step3', 'step4', 'step5'] as const
const { t } = useI18n()
const { mot } = useTools()
const { state } = mot
const last = computed(() => state.value.samples.at(-1))
const most = computed(() => Math.max(0, ...state.value.samples.map(s => s.interference)))
/** ArduPilot's own limits: up to 30 % is good, up to 60 % may do. */
const verdict = computed(() => {
  if (most.value < 30) {
    return 'good'
  }

  return most.value <= 60 ? 'grey' : 'bad'
})

onBeforeUnmount(() => {
  if (['starting', 'running'].includes(state.value.phase)) {
    void mot.stop()
  }
})
</script>

<style lang="postcss" scoped>
.plot {
  width: 400px;
  height: 240px;
  border: 1px solid var(--color-border);
  fill: var(--color-text);
}
</style>
