<template>
  <section class="parts" :aria-label="t('wizard.parts')">
    <h2>{{ t('wizard.parts') }}</h2>
    <p>{{ t('wizard.intro') }}</p>
    <p>{{ t('wizard.partsHelp') }}</p>
    <div class="form">
      <label v-for="name in NUMBERS" :key="name" class="field">
        <span>{{ t(`wizard.part.${name}`) }}</span>
        <NumberInput
          :model-value="parts[name]" :data-part="name"
          @update:model-value="value => set(name, value)"
        />
      </label>
      <label v-for="(values, name) in CHOICES" :key="name" class="field">
        <span>{{ t(`wizard.part.${name}`) }}</span>
        <Select
          :model-value="parts[name]" :options="values.map(value => ({ value, label: t(wordsOf(value)) }))" :data-part="name"
          @update:model-value="value => set(name, value)"
        />
      </label>
    </div>
    <div><CommandButton command="wizard.next" :args="{ step: PARTS_PAGE }" look="primary" icon-position="none" /></div>
  </section>
</template>

<script setup lang="ts">
// The wizard's first page: what the vehicle is made of, which the values of the steps are worked out from.
import { NumberInput, Select } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { useI18n } from 'vue-i18n'
import { useWizard } from './state'
import { PARTS_PAGE } from './steps'
import { CELLS } from './values'

const NUMBERS = ['prop', 'cells', 'capacity', 'poles'] as const
const CHOICES = { chemistry: Object.keys(CELLS), esc: ['', 'yes', 'no'], mcu: ['', 'f4', 'faster'] } as const

const { t } = useI18n()
const { parts } = useWizard()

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
