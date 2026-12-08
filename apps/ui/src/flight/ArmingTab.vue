<template>
  <div class="arming" data-testid="arming">
    <p class="state" :class="standing" role="status" data-testid="arming-state">
      {{ t(SAID[standing] ?? `flight.arming.state.${standing}`) }}
    </p>
    <template v-if="standing !== 'none' && standing !== 'armed'">
      <ul v-if="reasons.now.length > 0" class="reasons" data-testid="arming-now">
        <ArmingReason v-for="text in reasons.now" :key="sameAs(text)" :text="text" />
      </ul>
      <template v-if="reasons.tried.length > 0">
        <p class="note">{{ t('flight.arming.tried') }}</p>
        <ul class="reasons" data-testid="arming-tried">
          <ArmingReason v-for="text in reasons.tried" :key="sameAs(text)" :text="text" />
        </ul>
      </template>
      <p class="note">
        {{ t('flight.arming.again') }}
        <a :href="GUIDE" target="_blank" rel="noreferrer">{{ t('setup.guide') }}</a>
      </p>
      <div class="buttons"><CommandButton command="vehicle.arm" icon-position="none" /></div>
    </template>
  </div>
</template>

<script setup lang="ts">
// The Arming view: why the vehicle does not arm, in plain words, and what puts each reason right.
import { CommandButton } from '@flight-deck/ui-commands'
import { useI18n } from 'vue-i18n'
import ArmingReason from './ArmingReason.vue'
import { type Standing, sameAs } from './arming'
import { useArmingReasons } from './armingReasons'

/** ArduPilot's guide to the checks. */
const GUIDE = 'https://ardupilot.org/copter/docs/common-prearm-safety-checks.html'

/** What is said of it elsewhere too. */
const SAID: Partial<Record<Standing, string>> = { none: 'vehicle.notConnected', armed: 'flight.reason.armed' }

const { t } = useI18n()
const { reasons, standing } = useArmingReasons()
</script>

<style lang="postcss" scoped>
.arming {
  display: grid;
  gap: var(--space-3);
  align-content: start;
  padding: var(--space-3) var(--space-4);
}

.state,
.note {
  margin: 0;
}

.state {
  font-weight: 600;
}

.state.ready {
  color: var(--color-ok);
}

.state.reasons,
.state.waiting {
  color: var(--color-warn);
}

.reasons {
  padding: 0;
  margin: 0;
  list-style: none;
}

.note {
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

.note a {
  color: var(--color-accent);
}
</style>
