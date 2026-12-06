<template>
  <div class="quick" data-testid="quick">
    <StatCell v-for="cell in cells" :key="cell.key" :label="t(cell.key)" :data-quick="cell.key">{{ cell.text }}</StatCell>
  </div>
</template>

<script setup lang="ts">
// The Quick view: the values a pilot glances at, each a label over a number in the mono face, a dash while unknown.
import { StatCell } from '@flight-deck/design'
import { formatNumber } from '@flight-deck/ui-instruments'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useVehicle } from '../backend/vehicle'
import { quickValues } from './model'

const { t } = useI18n()
const { state } = useVehicle()
const cells = computed(() => quickValues(state.value).map(v => ({
  key: v.key,
  text: v.value === undefined ? '—' : formatNumber(v.value, v.decimals),
})))
</script>

<style lang="postcss" scoped>
.quick {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr));
  gap: var(--space-5) var(--space-4);
  padding: var(--space-4);
}
</style>
