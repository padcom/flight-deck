<template>
  <div class="esc-cal" data-testid="esc-calibration">
    <h3 class="label">{{ t('setup.esc.title') }}</h3>
    <Banner tone="warn">{{ t('setup.esc.propsOff') }}</Banner>
    <p class="note">{{ t('setup.esc.help') }}</p>
    <div class="actions">
      <CommandButton command="cal.esc.start" look="primary" icon-position="none" />
    </div>
    <p class="status" role="status" data-testid="esc-status" :data-status="status">{{ statusWords }}</p>
    <ol v-show="status === 'verified'" class="steps">
      <li v-for="step in STEPS" :key="step">{{ t(`setup.esc.step.${step}`) }}</li>
    </ol>
  </div>
</template>

<script setup lang="ts">
// The ESC calibration as Mission Planner does it for ArduCopter (AC3.3 and later): with the props off, the button (held to
// confirm) sets ESC_CALIBRATION to 3, written and read back through the parameter store, and the steps that follow are the
// user's, with the power: unplug USB and battery, plug the battery in, press the safety switch when the LEDs flash, the ESCs
// beep as they calibrate, then restart the flight controller normally.
import { Banner } from '@flight-deck/design'
import { statusOf } from '@flight-deck/param-metadata'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import { ESC_CALIBRATION } from '../commands/calibration'

/** What the user does after the parameter is set. */
const STEPS = ['unplug', 'battery', 'safety', 'beeps', 'restart'] as const

const { t } = useI18n()
const params = useParams()

const status = computed(() => {
  const facts = params.facts(ESC_CALIBRATION.param)

  return facts.vehicle === ESC_CALIBRATION.value && facts.draft === null ? 'verified' : statusOf(facts)
})
const statusWords = computed(() => {
  const has = params.has(ESC_CALIBRATION.param)

  return has ? t(`setup.esc.status.${status.value}`) : t('setup.esc.missing')
})
</script>

<style lang="postcss" scoped>
.esc-cal {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  max-width: 640px;
}

.label {
  margin: 0;
  font-size: var(--font-size-md);
  font-weight: 600;
}

.note,
.status {
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

.actions {
  display: flex;
  gap: var(--space-2);
}

.steps {
  margin: 0;
  font-size: var(--font-size-sm);
}
</style>
