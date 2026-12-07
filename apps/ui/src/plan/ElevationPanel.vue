<template>
  <section class="elevation" :aria-label="t('plan.elevation.label')" data-testid="elevation">
    <header>
      <strong>{{ t('plan.elevation.label') }}</strong>
      <span :class="{ low: least !== null && least < LOW }">{{ said }}</span>
      <CommandButton command="mission.elevationHide" icon-position="none" />
    </header>
    <div class="picture">
      <div class="heights"><span v-for="height in heights" :key="height">{{ height }} m</span></div>
      <svg viewBox="0 0 1000 100" preserveAspectRatio="none" role="img" :aria-label="said">
        <path class="axes" d="M0 5H1000M0 50H1000M0 95H1000M250 0V100M500 0V100M750 0V100" />
        <polygon class="ground" :points="`0,100 ${lineOf('ground')} 1000,100`" />
        <polyline class="flown" :points="lineOf('flown')" />
      </svg>
      <span />
      <div class="distances"><span v-for="km in distances" :key="km">{{ km }} km</span></div>
    </div>
  </section>
</template>

<script setup lang="ts">
// The mission seen from the side: the ground, and the height it flies at.
import { watchDebounced } from '@vueuse/core'
import { type ProfilePoint, leastClearance } from '@flight-deck/mission'
import { CommandButton, useCommandRunner } from '@flight-deck/ui-commands'
import { computed } from 'vue'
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

const QUARTERS = [0, 0.25, 0.5, 0.75, 1]
const distances = computed(() => QUARTERS.map(part => (range.value.length * part / 1000).toFixed(2)))
const heights = computed(() => {
  const { low, high } = range.value

  return least.value === null ? [] : [high, (low + high) / 2, low].map(height => height.toFixed(high - low > 10 ? 0 : 1))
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

watchDebounced(() => plan.value.items, () => void run('mission.elevation'), { deep: true, debounce: SETTLED })
</script>

<style lang="postcss" scoped>
.elevation {
  position: absolute;
  inset: auto 0 0;
  padding: var(--space-2);
  background: var(--color-surface);
  border-top: 1px solid var(--color-border);

  header {
    display: flex;
    gap: var(--space-4);
    align-items: center;
  }

  .picture {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 0 var(--space-2);
    font-size: var(--font-size-sm);
  }

  .heights,
  .distances {
    display: flex;
    justify-content: space-between;
  }

  .heights {
    flex-direction: column;
    text-align: right;
  }

  svg {
    display: block;
    width: 100%;
    height: 110px;
  }
}

.axes {
  stroke: var(--color-border);
  stroke-width: 1;
  vector-effect: non-scaling-stroke;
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
