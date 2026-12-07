<template>
  <section class="elevation" :aria-label="t('plan.elevation.label')" data-testid="elevation">
    <header>
      <strong>{{ t('plan.elevation.label') }}</strong>
      <span :class="{ low: least !== null && least < LOW }">{{ said }}</span>
      <CommandButton command="mission.elevationHide" icon-position="none" />
    </header>
    <svg viewBox="0 0 1000 100" preserveAspectRatio="none" role="img" :aria-label="said">
      <polygon class="ground" :points="`0,100 ${lineOf('ground')} 1000,100`" />
      <polyline class="flown" :points="lineOf('flown')" />
    </svg>
    <footer>
      <span v-if="least !== null">{{ t('plan.elevation.low', { height: Math.round(range.low) }) }}</span>
      <span v-if="least !== null">{{ t('plan.elevation.high', { height: Math.round(range.high) }) }}</span>
      <span>{{ t('plan.elevation.length', { km: (range.length / 1000).toFixed(2) }) }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
// The mission seen from the side: the ground, and the height it flies at.
import { type ProfilePoint, leastClearance } from '@flight-deck/mission'
import { CommandButton, useCommandRunner } from '@flight-deck/ui-commands'
import { computed, onBeforeUnmount, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { usePlan } from './state'

const props = defineProps<{
  /** The picture. */
  points: readonly ProfilePoint[]
}>()

/** A height over the ground that is low (m). */
const LOW = 10

/** How long the mission must be left alone before it is looked at again (ms). */
const SETTLED = 800

const { t } = useI18n()
const run = useCommandRunner()
const { plan } = usePlan()
const least = computed(() => leastClearance(props.points))
const said = computed(() => (least.value === null
  ? t('plan.elevation.unknown')
  : t('plan.elevation.least', { height: Math.round(least.value) })))
const range = computed(() => {
  const heights = props.points.flatMap(({ ground, flown }) => [ground, flown]).filter(height => height !== null)

  return { low: Math.min(...heights), high: Math.max(...heights), length: props.points.at(-1)?.distance ?? 0 }
})

/**
 * A line of the picture.
 *
 * @param what the ground's or the vehicle's
 * @returns its points
 */
function lineOf(what: 'ground' | 'flown'): string {
  const { low, high, length } = range.value
  const tall = Math.max(1, high - low)

  return props.points.filter(point => point[what] !== null).map(point => (
    `${(point.distance / Math.max(1, length) * 1000).toFixed(1)},${(95 - (point[what]! - low) / tall * 90).toFixed(1)}`
  )).join(' ')
}

let timer: ReturnType<typeof setTimeout> | undefined
watch(() => plan.value.items, () => {
  clearTimeout(timer)
  timer = setTimeout(() => void run('mission.elevation'), SETTLED)
}, { deep: true })
onBeforeUnmount(() => clearTimeout(timer))
</script>

<style lang="postcss" scoped>
.elevation {
  position: absolute;
  inset: auto 0 0;
  padding: var(--space-2);
  background: var(--color-surface);
  border-top: 1px solid var(--color-border);

  header,
  footer {
    display: flex;
    gap: var(--space-4);
    align-items: center;
  }

  svg {
    display: block;
    width: 100%;
    height: 110px;
  }
}

.ground {
  fill: #6b5a3e;
}

.flown {
  fill: none;
  stroke: #4cc9f0;
  stroke-width: 2;
  vector-effect: non-scaling-stroke;
}

.low {
  color: var(--color-error, #ff6b6b);
}
</style>
