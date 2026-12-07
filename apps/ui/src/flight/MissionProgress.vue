<template>
  <div v-if="progress" class="progress" data-testid="mission-progress">
    <span>{{ t('flight.missionProgress', words) }}</span>
    <progress :value="progress.done" :max="progress.total" :aria-label="t('flight.missionProgressLabel')" />
  </div>
</template>

<script setup lang="ts">
// How far along its mission the vehicle is, over Flight Data's map while it flies one.
import { formatNumber } from '@flight-deck/ui-instruments'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useVehicle } from '../backend/vehicle'
import { useHeld } from '../plan/held'
import { usePreferences } from '../preferences'
import { inLength } from '../units'
import { progressOf } from './missionProgress'

const { t } = useI18n()
const { state } = useVehicle()
const { units } = usePreferences()
const { plan } = useHeld()
const flies = computed(() => state.value.heartbeat?.armed === true && state.value.heartbeat.modeName === 'AUTO')
const progress = computed(() => {
  const { wpNumber, wpDist } = state.value.values

  return flies.value && typeof wpNumber === 'number' ? progressOf(plan.value.items, wpNumber, wpDist ?? 0) : null
})
const words = computed(() => {
  const { done, total } = progress.value!

  return {
    done: formatNumber(inLength(done, units.value), 0), total: formatNumber(inLength(total, units.value), 0),
    unit: units.value.length,
  }
})
</script>

<style lang="postcss" scoped>
.progress {
  position: absolute;
  inset: auto 0 var(--space-6);
  display: grid;
  gap: var(--space-1);
  justify-items: center;
  width: max-content;
  padding: var(--space-1) var(--space-2);
  margin-inline: auto;
  font-size: var(--font-size-sm);
  color: var(--color-text);
  pointer-events: none;
  background: var(--color-map);
}

progress {
  width: 240px;
}
</style>
