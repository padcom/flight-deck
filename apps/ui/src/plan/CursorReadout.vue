<template>
  <p v-if="at" class="cursor-readout" data-testid="cursor-readout">
    {{ formatPlace(at, settings.coordinates.value) }}<template v-if="ground !== null"> · {{ height }}</template>
    <template v-if="leg"> · {{ leg }}</template>
  </p>
</template>

<script setup lang="ts">
// Where the pointer is over the Flight Planner's map: the place, how high the ground is there, and how far it is from the
// selected item (from home when none is).
import { watchDebounced } from '@vueuse/core'
import { bearingBetween, distanceBetween, formatPlace } from '@flight-deck/mission'
import type { LatLon } from '@flight-deck/ui-map'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'
import { usePreferences } from '../preferences'
import { inHeight, inLength } from '../units'
import { usePlan } from './state'

const props = defineProps<{
  /** Where the pointer is. */
  at: LatLon | null
  /** Where home is. */
  home: LatLon | null
}>()

/** How long the pointer must rest before the ground is asked for (ms). */
const RESTED = 300

const { t } = useI18n()
const { settings, units } = usePreferences()
const { heights } = useTools().ground
const { pins, selected } = usePlan()
const ground = ref<number | null>(null)
const length = (metres: number): string => `${inLength(metres, units.value).toFixed(0)} ${units.value.length}`
const height = computed(() => t('plan.cursor.ground', {
  height: `${inHeight(ground.value ?? 0, units.value).toFixed(0)} ${units.value.height}`,
}))
const leg = computed(() => {
  const from = pins.value.find(({ id }) => id === selected.value) ?? props.home

  return from && props.at
    ? t('plan.cursor.leg', {
      distance: length(distanceBetween(from, props.at)), bearing: bearingBetween(from, props.at).toFixed(0),
    })
    : ''
})

watchDebounced(() => props.at, async at => {
  const [found = null] = at === null ? [] : await heights([at])
  ground.value = found
}, { debounce: RESTED })
</script>

<style lang="postcss" scoped>
.cursor-readout {
  position: absolute;
  top: var(--space-2);
  left: 50%;
  z-index: 1;
  padding: 0 var(--space-2);
  margin: 0;
  font-family: var(--font-mono);
  font-size: var(--font-size-sm);
  pointer-events: none;
  background: var(--color-map);
  transform: translateX(-50%);
}
</style>
