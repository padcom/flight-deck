<template>
  <dl class="plan-side-stats" :title="t('plan.time.note')">
    <div><dt>{{ t('plan.time.time') }}</dt><dd data-testid="plan-time">{{ time }}</dd></div>
    <div v-if="used !== null" :class="{ 'plan-over': used > MOST_USED }">
      <dt>{{ t('plan.time.battery') }}</dt><dd data-testid="plan-battery">{{ Math.round(used) }} %</dd>
    </div>
  </dl>
  <label v-for="name in fields" :key="name" class="plan-side-field">
    <span>{{ t(`plan.time.${name}`, { unit: units.speed }) }}</span>
    <NumberInput :data-pace="name" :model-value="shown(name)" @update:model-value="value => set(name, value)" />
  </label>
</template>

<script setup lang="ts">
// How long the mission takes, and how much of the battery. What the vehicle says is not asked for.
import { NumberInput } from '@flight-deck/design'
import { durationOf } from '@flight-deck/mission'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import { useVehicle } from '../backend/vehicle'
import { usePreferences } from '../preferences'
import { persisted } from '../settings'
import { SPEEDS } from '../units'
import { FIRST_PACE, MOST_USED, type PaceForm, batteryUsed, paceOf, paceSetting, speedOf, timeText } from './pace'
import { usePlan } from './state'

const { t } = useI18n()
const { plan, home: planned } = usePlan()
const { values } = useParams()
const { state: vehicle } = useVehicle()
const { units } = usePreferences()
const form = persisted(localStorage, 'flight-deck:pace', FIRST_PACE, paceSetting)
/** (as a text: the vehicle's state is new many times a second, where home is is not) */
const home = computed(() => JSON.stringify(vehicle.value.home ?? planned.value))
const duration = computed(() => (
  durationOf(plan.value, JSON.parse(home.value) as typeof planned.value, paceOf(values.value, form.value.speed))
))
const time = computed(() => `${duration.value.endless ? '> ' : ''}${timeText(duration.value.seconds)}`)
const ownCapacity = computed(() => Number(values.value.get('BATT_CAPACITY')?.value))
const used = computed(() => batteryUsed(duration.value.seconds, form.value.current, ownCapacity.value || form.value.capacity))
const fields = computed<(keyof PaceForm)[]>(() => [
  ...speedOf(values.value, 'speed') === null ? ['speed'] as const : [],
  'current',
  ...ownCapacity.value > 0 ? [] : ['capacity'] as const,
])

/**
 * How many of the units shown one of the vehicle's is.
 *
 * @param name the field
 * @returns the factor
 */
function factor(name: keyof PaceForm): number {
  return name === 'speed' ? SPEEDS[units.value.speed] : 1
}

/**
 * A field as it is shown.
 *
 * @param name the field
 * @returns the number
 */
function shown(name: keyof PaceForm): number {
  return Math.round(form.value[name] * factor(name) * 100) / 100
}

/**
 * Sets a field.
 *
 * @param name the field
 * @param value the number (nothing is kept as it was)
 */
function set(name: keyof PaceForm, value: number | null): void {
  if (value !== null) {
    form.value = { ...form.value, [name]: Math.max(0, value / factor(name)) }
  }
}
</script>
