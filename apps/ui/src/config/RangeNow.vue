<template>
  <p role="status" data-testid="range-now">
    <template v-if="ranges.length === 0">{{ t('setup.range.none') }}</template>
    <span v-for="range in ranges" :key="range.n" class="range">{{ t('setup.range.now', range) }}</span>
  </p>
</template>

<script setup lang="ts">
// What the rangefinders measure now.
import { formatNumber } from '@flight-deck/ui-instruments'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useVehicle } from '../backend/vehicle'

/** The rangefinders ArduPilot has room for. */
const NUMBERS = Array.from({ length: 10 }, (_, i) => i + 1)

const { t } = useI18n()
const { state } = useVehicle()
const ranges = computed(() => NUMBERS.flatMap(n => {
  const metres = state.value.values[`range${n}`]

  return typeof metres !== 'number' ? [] : [{ n, metres: formatNumber(metres, 2) }]
}))
</script>

<style lang="postcss" scoped>
.range {
  margin-right: var(--space-4);
}
</style>
