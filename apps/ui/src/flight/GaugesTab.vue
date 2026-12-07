<template>
  <div class="gauges">
    <svg v-for="one in gauges" :key="one.id" viewBox="-100 -100 200 200" role="img" :aria-label="one.label + ': ' + one.text">
      <circle r="94" class="face" />
      <g v-for="mark in one.marks" :key="mark.value">
        <line x1="0" y1="-92" x2="0" y2="-82" class="tick" :transform="`rotate(${mark.angle})`" />
        <text class="mark" text-anchor="middle" :x="mark.x" :y="mark.y">{{ mark.value }}</text>
      </g>
      <text class="label" y="30" text-anchor="middle">{{ one.label }}</text>
      <text class="value" y="82" text-anchor="middle">{{ one.text }}</text>
      <polygon v-if="one.angle !== null" class="needle" points="-4,12 4,12 1,-78 -1,-78" :transform="`rotate(${one.angle})`" />
      <circle r="6" class="hub" />
    </svg>
  </div>
</template>

<script setup lang="ts">
// The Gauges view: vertical speed, ground speed, altitude and heading as round gauges.
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useVehicle } from '../backend/vehicle'
import { usePreferences } from '../preferences'
import { labelled } from '../units'
import { fieldText, quickField } from './fields'
import { GAUGES, type Gauge, marks, needle, stretched } from './gauges'

/** How far from the middle the numbers of the scale are. */
const NUMBERS = 66
const { t } = useI18n()
const { state } = useVehicle()
const { units } = usePreferences()

/**
 * The marks of a gauge with where their numbers are.
 *
 * @param gauge the gauge
 * @returns the marks
 */
function placed(gauge: Gauge): { value: number, angle: number, x: number, y: number }[] {
  return marks(gauge).map(mark => {
    const turn = mark.angle * Math.PI / 180

    return { ...mark, x: NUMBERS * Math.sin(turn), y: 4 - NUMBERS * Math.cos(turn) }
  })
}

const gauges = computed(() => GAUGES.map(base => {
  const field = quickField(base.id)!
  const { label, factor } = labelled(t(field.labelKey), units.value, field.id)
  const value = field.read(state.value)
  const known = typeof value === 'number' ? value * factor : null
  const gauge = stretched(base, known ?? 0)

  return {
    id: base.id, label, text: fieldText(field, state.value, factor), marks: placed(gauge),
    angle: known === null ? null : needle(gauge, known),
  }
}))
</script>

<style lang="postcss" scoped>
.gauges {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: var(--space-3);
  padding: var(--space-3);
}

.face {
  fill: var(--color-bg);
  stroke: var(--color-border);
  stroke-width: 3;
}

.tick {
  stroke: var(--color-text);
  stroke-width: 2;
}

.mark,
.label {
  font-size: 12px;
  fill: var(--color-text-muted);
}

.value {
  font-family: var(--font-mono);
  font-size: 20px;
  fill: var(--color-text);
}

.needle,
.hub {
  fill: var(--color-accent);
}
</style>
