<template>
  <span class="pulse-bar" :class="{ upright }">
    <span
      class="bar" role="meter" :aria-label="label" :aria-valuemin="PULSE_RANGE.low" :aria-valuemax="PULSE_RANGE.high"
      :aria-valuenow="pulse"
    >
      <span class="fill" :style="fillOf(pulse)" />
      <span v-if="min > 0" class="mark" :style="markAt(min)" />
      <span v-if="max > 0" class="mark" :style="markAt(max)" />
      <span class="words">
        <span><slot>{{ label }}</slot></span>
        <span class="pulse" data-testid="radio-pulse">{{ pulse > 0 ? t('setup.radio.pulse', { pulse }) : '–' }}</span>
      </span>
    </span>
  </span>
</template>

<script setup lang="ts">
// A pulse (of the radio, or of an output) as Mission Planner's bars show one: its name and its length over the bar, and where it
// was at its least and most.
import { useI18n } from 'vue-i18n'
import { PULSE_RANGE, barValue } from './radioCal'

const props = withDefaults(defineProps<{
  /** What it is the pulse of. */
  label: string
  /** The pulse (µs; 0: none). */
  pulse: number
  /** The least it was (0: not known). */
  min?: number
  /** The most. */
  max?: number
  /** Whether the bar stands. */
  upright?: boolean
}>(), { min: 0, max: 0, upright: false })

const { t } = useI18n()

/**
 * Where a pulse is on the bar, as a CSS length.
 *
 * @param pulse the pulse (µs)
 * @returns the percent
 */
const percent = (pulse: number): string => `${Math.round(Math.min(1, Math.max(0, barValue(pulse))) * 100)}%`

/**
 * How far the bar is filled.
 *
 * @param pulse the pulse
 * @returns the style
 */
const fillOf = (pulse: number): Record<string, string> => ({ [props.upright ? 'height' : 'width']: percent(pulse) })

/**
 * Where a mark is.
 *
 * @param pulse the pulse it marks
 * @returns the style
 */
const markAt = (pulse: number): Record<string, string> => ({ [props.upright ? 'bottom' : 'left']: percent(pulse) })
</script>

<style lang="postcss" scoped>
.pulse-bar {
  display: block;
  min-width: 0;
}

.bar {
  position: relative;
  display: block;
  height: 30px;
  overflow: hidden;
  background: var(--color-surface-raised);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
}

.fill {
  position: absolute;
  inset: 0 auto 0 0;
  background: color-mix(in srgb, var(--color-ok) 55%, transparent);
}

.mark {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 2px;
  background: var(--color-error);
}

.words {
  position: absolute;
  inset: 0;
  display: flex;
  gap: var(--space-2);
  align-items: center;
  justify-content: space-between;
  padding: 0 var(--space-2);
  font-size: var(--font-size-sm);
  white-space: nowrap;
}

.pulse {
  font-variant-numeric: tabular-nums;
}

.upright,
.upright .bar {
  height: 100%;
}

.upright .fill {
  inset: auto 0 0;
}

.upright .mark {
  inset: auto 0;
  width: auto;
  height: 2px;
}

.upright .words {
  flex-direction: column;
  justify-content: center;
}
</style>
