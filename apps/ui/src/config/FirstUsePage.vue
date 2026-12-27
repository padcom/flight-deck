<template>
  <section class="first-use" :aria-label="title" data-screen="FirstUse">
    <h2 class="title">{{ title }}</h2>
    <p class="note">{{ t('setup.firstUse.help') }}</p>
    <ol class="steps">
      <li v-for="step in steps" :key="step.id" class="step" :data-step="step.id" :data-status="step.status">
        <Badge class="mark" :tone="TONES[step.status]">{{ t(`setup.firstUse.status.${step.status}`) }}</Badge>
        <span class="words">{{ t(`setup.firstUse.step.${step.id}`) }}</span>
        <CommandButton
          v-if="step.page !== undefined" command="nav.page" :args="{ page: step.page }"
          :look="step.status === 'todo' ? 'primary' : 'default'"
          :label="t('flight.arming.open', { page: t(titleKey(step.page)) })" icon-position="none"
        />
        <CommandButton
          v-else-if="step.param !== undefined" command="params.select" :args="{ name: step.param }" :label="step.param"
          icon-position="none"
        />
      </li>
    </ol>
    <template v-if="standing !== 'none'">
      <h3 class="title">{{ t('setup.firstUse.vehicle') }}</h3>
      <p class="state" :class="standing" role="status" data-testid="first-use-state">
        {{ t(standing === 'armed' ? 'flight.reason.armed' : `flight.arming.state.${standing}`) }}
      </p>
      <ul v-if="standing !== 'armed' && reasons.now.length > 0" class="reasons" data-testid="first-use-reasons">
        <ArmingReason v-for="text in reasons.now" :key="sameAs(text)" :text="text" />
      </ul>
    </template>
  </section>
</template>

<script setup lang="ts">
// Setup's first page: what has to be done before this kind of vehicle can be armed at all, each step with how it is by the
// vehicle's parameters and the page where it is done (firstUse.ts); and under it what the vehicle itself says keeps it from
// arming, which its checks say again and again while the page is shown.
import { Badge } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import { useVehicle } from '../backend/vehicle'
import ArmingReason from '../flight/ArmingReason.vue'
import { sameAs } from '../flight/arming'
import { useArmingReasons } from '../flight/armingReasons'
import { firstSteps } from './firstUse'
import { titleKey } from './pages'

defineProps<{
  /** Its title. */
  title: string
}>()

/** The colour of each status. */
const TONES = { done: 'ok', todo: 'warn', check: 'info' } as const

const { t } = useI18n()
const params = useParams()
const vehicle = useVehicle()
const { reasons, standing } = useArmingReasons()
const steps = computed(() => firstSteps(
  vehicle.state.value.heartbeat?.type ?? null, name => params.values.value.get(name)?.value,
))
</script>

<style lang="postcss" scoped>
.first-use {
  display: grid;
  gap: var(--space-4);
  align-content: start;
  max-width: 60em;
  padding: var(--space-4) var(--space-6);
}

.title,
.note,
.state {
  margin: 0;
}

.title {
  font-size: var(--font-size-lg);
  font-weight: 600;
}

.note {
  color: var(--color-text-muted);
}

.steps,
.reasons {
  padding: 0;
  margin: 0;
  list-style: none;
}

.step {
  display: grid;
  grid-template-columns: 9em minmax(0, 1fr) auto;
  gap: var(--space-3);
  align-items: center;
  padding: var(--space-3) 0;
  border-bottom: 1px solid var(--color-border);
}

.mark {
  justify-self: start;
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
</style>
