<template>
  <section class="compasses">
    <h3>{{ t('logs.compasses.title') }}</h3>
    <p v-if="fits.length === 0">{{ t('logs.compasses.none') }}</p>
    <template v-else>
      <p>{{ t('logs.compasses.about') }}</p>
      <article v-for="fit in fits" :key="fit.compass" :data-compass-fit="fit.compass">
        <h4>{{ t('logs.compasses.number', { number: fit.compass }) }}</h4>
        <p>{{ t('logs.compasses.error', { before: milligauss(fit.before), after: milligauss(fit.after) }) }}</p>
        <p>{{ t('logs.compasses.covered', { percent: Math.round(fit.covered * 100) }) }}</p>
        <dl class="params">
          <template v-for="one in fit.params" :key="one.name">
            <dt>{{ one.name }}</dt>
            <dd>{{ numberText(one.value) }}</dd>
          </template>
        </dl>
      </article>
      <CommandButton command="log.compasses" icon-position="none" />
    </template>
  </section>
</template>

<script setup lang="ts">
// The compasses' calibrations, worked out from a log.
import type { LogCompassFit } from '@flight-deck/contract'
import { numberText } from '@flight-deck/numbers'
import { CommandButton } from '@flight-deck/ui-commands'
import { useI18n } from 'vue-i18n'

defineProps<{
  /** The calibrations. */
  fits: readonly LogCompassFit[]
}>()

const { t } = useI18n()

/**
 * An error in milligauss.
 *
 * @param gauss the error
 * @returns the text
 */
function milligauss(gauss: number): string {
  return (gauss * 1000).toFixed(0)
}
</script>

<style scoped lang="postcss">
.compasses {
  margin-block: var(--space-4);
}

.params {
  display: grid;
  grid-template-columns: max-content max-content;
  gap: var(--space-1) var(--space-4);
}
</style>
