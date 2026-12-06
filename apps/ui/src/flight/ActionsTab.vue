<template>
  <div class="actions-tab">
    <section class="group">
      <h3 class="group-title">{{ t('flight.actions.arming') }}</h3>
      <div class="buttons">
        <CommandButton command="vehicle.arm" look="flight" icon-position="none" />
        <CommandButton command="vehicle.disarm" look="flight" icon-position="none" />
        <CommandButton command="vehicle.takeoff.ask" icon-position="none" />
      </div>
    </section>
    <section class="group">
      <h3 class="group-title">{{ t('flight.actions.modes') }}</h3>
      <div class="buttons modes">
        <CommandButton
          v-for="mode in COPTER_MODES"
          :key="mode.number"
          command="vehicle.mode"
          :args="{ mode: mode.number }"
          :label="t(mode.labelKey)"
          icon-position="none"
        />
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
// The Actions view: arm, disarm, take off and the common flight modes, each a button that is a command (it says why it can't
// run, and runs through `invoke`, with its confirmation).
import { CommandButton } from '@flight-deck/ui-commands'
import { useI18n } from 'vue-i18n'
import { COPTER_MODES } from '../commands/vehicle'

const { t } = useI18n()
</script>

<style lang="postcss" scoped>
.actions-tab {
  display: grid;
  gap: var(--space-5);
  padding: var(--space-4);
}

.group {
  display: grid;
  gap: var(--space-2);
}

.group-title {
  margin: 0;
  font-size: var(--font-size-section);
  font-weight: 600;
  color: var(--color-text-muted);
  text-transform: uppercase;
  letter-spacing: var(--letter-spacing-section);
}

.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
</style>
