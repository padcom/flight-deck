<template>
  <section class="motor-page" :aria-label="title" data-screen="ConfigMotorTest">
    <h2 class="title">{{ title }}</h2>
    <Banner tone="warn">{{ t('motors.warning') }}</Banner>
    <Checkbox v-model="propsOff" data-testid="props-off">{{ t('motors.propsOff') }}</Checkbox>
    <label v-for="field in FIELDS" :key="field" class="field">
      <span>{{ t(`motors.${field}`) }}</span>
      <NumberInput v-model="spin[field]" :data-motor-field="field" />
    </label>
    <p class="note">{{ t('motors.order') }}</p>
    <div class="actions">
      <CommandButton
        v-for="motor in motors"
        :key="motor"
        command="motor.test"
        :args="{ motor, throttle: Number(spin.throttle), seconds: Number(spin.seconds) }"
        :label="t('motors.name', { letter: letterOf(motor) })"
        :data-motor="motor"
        icon-position="none"
      />
      <CommandButton command="motor.stop" look="primary" icon-position="none" />
    </div>
    <ConfigPage v-if="page.items.length > 0" class="spin" :page="page" :title="t('motors.spin')" />
  </section>
</template>

<script setup lang="ts">
// Mission Planner's Motor Test (ConfigMotorTest): one motor at a time, for a moment, in the order the frame tests them (A is the
// first, clockwise from the front right); and the throttles the motors idle at (MOT_SPIN_ARM and MOT_SPIN_MIN). The buttons are
// commands (commands/motors.ts). The word that the propellers are off is for as long as the page is shown.
import { Banner, Checkbox, NumberInput } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed, inject, onBeforeUnmount, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import ConfigPage from './ConfigPage.vue'
import type { PageDescriptor } from './descriptor'
import { PROPS_OFF, letterOf, motorCount } from './motors'

defineProps<{
  /** Its title. */
  title: string
}>()

const FIELDS = ['throttle', 'seconds'] as const

const { t } = useI18n()
const params = useParams()
const propsOff = inject(PROPS_OFF, ref(false))
const spin = reactive<Record<typeof FIELDS[number], number | null>>({ throttle: 5, seconds: 1 })
const frame = computed(() => ['FRAME_CLASS', 'Q_FRAME_CLASS'].map(name => params.facts(name).vehicle).find(v => v !== undefined))
const motors = computed(() => Array.from({ length: motorCount(frame.value) }, (_, i) => i + 1))
const page = computed<PageDescriptor>(() => ({
  screen: 'ConfigMotorTest', actions: [],
  items: ['MOT_SPIN_ARM', 'MOT_SPIN_MIN', 'Q_M_SPIN_ARM', 'Q_M_SPIN_MIN'].filter(name => params.has(name))
    .map(id => ({ kind: 'param', id, control: id, numeric: true })),
}))

onBeforeUnmount(() => {
  propsOff.value = false
})
</script>

<style lang="postcss" scoped>
.motor-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  align-items: flex-start;
  min-height: 0;
  padding: var(--space-4) var(--space-6);
  overflow: auto;
}

.title {
  margin: 0;
  font-size: var(--font-size-lg);
  font-weight: 600;
}

.field {
  display: grid;
  grid-template-columns: 12em 8em;
  gap: var(--space-3);
  align-items: center;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.note {
  margin: 0;
  color: var(--color-text-muted);
}

.spin {
  align-self: stretch;
  padding: 0;
  overflow: visible;
}
</style>
