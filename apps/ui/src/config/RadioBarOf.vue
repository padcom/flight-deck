<template>
  <div class="radio-bar" :class="{ upright }">
    <PulseBar
      :label="t('setup.radio.channel', { n: bar.channel })" :pulse="bar.pulse" :min="bar.min" :max="bar.max" :upright="upright"
    >
      {{ bar.role === null ? t('setup.radio.channel', { n: bar.channel }) : t(`setup.radio.role.${bar.role}`) }}
    </PulseBar>
    <Checkbox
      v-if="params.has(reversal)" :model-value="shownValue(params.facts(reversal)) === 1"
      :aria-label="t('setup.radio.reversedOf', { n: bar.channel })" :data-reversed="bar.channel"
      @update:model-value="on => params.draft(reversal, on ? 1 : 0)"
    >{{ t('setup.radio.reversed') }}</Checkbox>
  </div>
</template>

<script setup lang="ts">
// A channel of the radio: its pulse, and whether it is turned round.
import { Checkbox } from '@flight-deck/design'
import { shownValue } from '@flight-deck/param-metadata'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import PulseBar from './PulseBar.vue'
import type { RadioBar } from './radioCal'

const props = defineProps<{
  /** The channel. */
  bar: RadioBar
  /** Whether its bar stands. */
  upright?: boolean
}>()

const { t } = useI18n()
const params = useParams()

/** The parameter that turns it round. */
const reversal = computed(() => `RC${props.bar.channel}_REVERSED`)
</script>

<style lang="postcss" scoped>
.radio-bar {
  display: grid;
  grid-template-columns: minmax(0, 1fr) max-content;
  gap: var(--space-2);
  align-items: center;
  height: 100%;
  font-size: var(--font-size-sm);
}

.upright {
  grid-template-columns: 88px max-content;
  justify-content: center;
}

.upright > :first-child {
  height: 100%;
}
</style>
