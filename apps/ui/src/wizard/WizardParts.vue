<template>
  <section class="parts" :aria-label="t('wizard.parts')">
    <h2>{{ t('wizard.parts') }}</h2>
    <p>{{ t('wizard.intro') }}</p>
    <p>{{ t('wizard.partsHelp') }}</p>
    <div class="form">
      <label class="field">
        <span>{{ t('wizard.part.vehicle') }}</span>
        <Select
          :model-value="kind ?? ''" :options="KINDS.map(value => ({ value, label: t(`wizard.choice.${value}`) }))"
          data-part="vehicle" :disabled="connected" @update:model-value="value => set('vehicle', value)"
        />
      </label>
      <label v-for="name in asked" :key="name" class="field">
        <span>{{ t(`wizard.part.${name}`) }}</span>
        <Select
          v-if="name in CHOICES" :model-value="String(parts[name])" :data-part="name"
          :options="CHOICES[name as Choice].map(value => ({ value, label: t(wordsOf(value)) }))"
          @update:model-value="value => set(name, value)"
        />
        <NumberInput
          v-else :model-value="parts[name] as number | null" :data-part="name"
          @update:model-value="value => set(name, value)"
        />
      </label>
    </div>
    <div><CommandButton command="wizard.next" :args="{ step: PARTS_PAGE }" look="primary" icon-position="none" /></div>
  </section>
</template>

<script setup lang="ts">
// The wizard's first page: the kind of vehicle (chosen here only when none is connected), and what it is made of, which the
// values of the steps are worked out from.
import { NumberInput, Select } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useVehicle } from '../backend/vehicle'
import { useKind, useWizard } from './state'
import { KINDS, PARTS_PAGE } from './steps'
import { CELLS, PARTS_OF } from './values'

/** The parts chosen from a list, and the choices. */
const CHOICES = {
  chemistry: Object.keys(CELLS), esc: ['', 'yes', 'no'], mcu: ['', 'f4', 'faster'], body: ['', 'car', 'boat'],
  steering: ['', 'normal', 'skid'], vtol: ['', 'yes', 'no'],
} as const

/** A part chosen from a list. */
type Choice = keyof typeof CHOICES

const { t } = useI18n()
const { parts } = useWizard()
const vehicle = useVehicle()
const kind = useKind()
const connected = computed(() => vehicle.state.value.heartbeat !== null)
const asked = computed(() => PARTS_OF[kind.value ?? 'copter'])

/**
 * The words of a choice.
 *
 * @param value the choice
 * @returns their key
 */
const wordsOf = (value: string): string => (value in CELLS ? `setup.tune.${value}` : `wizard.choice.${value || 'unknown'}`)

/**
 * Takes a part.
 *
 * @param name which
 * @param value what it is
 */
function set(name: string, value: number | string | null): void {
  parts.value = { ...parts.value, [name]: value }
}
</script>

<style lang="postcss" scoped>
.parts {
  display: grid;
  gap: var(--space-4);
  justify-items: start;
}

h2,
p {
  max-width: 75ch;
  margin: 0;
}

h2 {
  font-size: var(--font-size-lg);
  font-weight: 600;
}

.form {
  display: grid;
  gap: var(--space-2);
}

.field {
  display: grid;
  grid-template-columns: 20em minmax(10em, auto);
  gap: var(--space-3);
  align-items: center;
}
</style>
