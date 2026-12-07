<template>
  <g class="turn">
    <g v-if="turnAt !== null" role="img" :aria-label="t('hud.turn')" data-hud-turn>
      <path class="turn-scale" d="M150 278h120M170 274v8M210 272v12M250 274v8" fill="none" />
      <rect class="turn-mark" :x="turnAt - 3" y="273" width="6" height="10" />
    </g>
    <text v-if="crosstrack !== undefined" class="word" x="210" y="268" text-anchor="middle" data-hud="crosstrack">
      {{ t('hud.crosstrack', { value: formatNumber(crosstrack, 1), unit }) }}
    </text>
    <text v-if="time !== ''" class="word" x="6" y="18" data-hud="time">{{ time }}</text>
  </g>
</template>

<script setup lang="ts">
// How fast the vehicle turns (a mark at either side: a standard turn, 3 degrees a second), how far it is beside its course, and
// the time.
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { formatNumber } from '../lib/format'

const props = defineProps<{
  /** How fast it turns (degrees a second), if known. */
  turn?: number | undefined
  /** How far it is beside its course, if it follows one. */
  crosstrack?: number | undefined
  /** The unit of that. */
  unit: string
  /** The time, as text. */
  time: string
}>()

/** A standard turn (degrees a second), how far from the middle its mark is (px), and the farthest. */
const [STANDARD, STANDARD_PX, FARTHEST] = [3, 40, 60]

const { t } = useI18n()
const turnAt = computed(() => (props.turn === undefined
  ? null
  : 210 + Math.min(Math.max(props.turn / STANDARD * STANDARD_PX, -FARTHEST), FARTHEST)))
</script>
