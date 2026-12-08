<template>
  <section class="motor-page" :aria-label="title" data-screen="ConfigMotorTest">
    <header class="head">
      <h2 class="title">{{ title }}</h2>
      <CommandButton v-if="spins.length > 0" command="params.write" icon-position="left" />
    </header>
    <Banner tone="warn">{{ t('motors.warning') }}</Banner>
    <Checkbox v-model="propsOff" data-testid="props-off">{{ t('motors.propsOff') }}</Checkbox>
    <div class="test">
      <div class="part">
        <div class="fields">
          <label v-for="field in FIELDS" :key="field" class="number">
            <span>{{ t(`motors.${field}`) }}</span>
            <NumberInput v-model="spin[field]" :data-motor-field="field" />
          </label>
        </div>
        <div class="motors">
          <CommandButton command="motor.stop" look="primary" icon-position="none" />
          <CommandButton
            v-for="motor in motors"
            :key="motor"
            command="motor.test"
            :args="{ motor, throttle: Number(spin.throttle), seconds: Number(spin.seconds) }"
            :label="nameOf(motor)"
            :data-motor="motor"
            icon-position="none"
          />
          <CommandButton
            command="motor.sequence"
            :args="{ count: motors.length, throttle: Number(spin.throttle), seconds: Number(spin.seconds) }"
            icon-position="none"
          />
        </div>
        <p v-if="!rover" class="note">{{ t('motors.order') }}</p>
      </div>
      <div class="part">
        <ParamLine v-for="name in spins" :key="name" :names="[name]" />
        <MotorLayout v-if="layout.length > 0" :motors="layout" />
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
// Mission Planner's Motor Test (ConfigMotorTest): one motor at a time, for a moment, in the order the frame tests them (A is the
// first, clockwise from the front right); and the throttles the motors idle at (MOT_SPIN_ARM and MOT_SPIN_MIN). The buttons are
// commands (commands/motors.ts). The word that the propellers are off is for as long as the page is shown.
import { Banner, Checkbox, NumberInput } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed, onBeforeUnmount, reactive } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import { useVehicle } from '../backend/vehicle'
import MotorLayout from './MotorLayout.vue'
import ParamLine from './ParamLine.vue'
import { usePropsOff, layoutOf, letterOf, motorCount } from './motors'

defineProps<{
  /** Its title. */
  title: string
}>()

/** The MAV_TYPEs of rovers and boats. */
const ROVERS: readonly number[] = [10, 11]

/** What a rover tests: the throttle, the steering, the left motor and the right one. */
const ROVER_MOTORS = 4

const FIELDS = ['throttle', 'seconds'] as const

const { t } = useI18n()
const params = useParams()
const vehicle = useVehicle()
const propsOff = usePropsOff()
const spin = reactive<Record<typeof FIELDS[number], number | null>>({ throttle: 5, seconds: 1 })
const frame = computed(() => ['FRAME_CLASS', 'Q_FRAME_CLASS'].map(name => params.facts(name).vehicle).find(v => v !== undefined))
const type = computed(() => ['FRAME_TYPE', 'Q_FRAME_TYPE'].map(name => params.facts(name).vehicle).find(v => v !== undefined))
const rover = computed(() => ROVERS.includes(vehicle.state.value.heartbeat?.type ?? 0))
const layout = computed(() => (rover.value ? [] : layoutOf(frame.value, type.value)))
const motors = computed(() => {
  const count = rover.value ? ROVER_MOTORS : motorCount(frame.value)

  return Array.from({ length: layout.value.length || count }, (_, i) => i + 1)
})

/**
 * The name of a motor: its letter, its output, and which way it turns.
 *
 * @param order its place in the test's order
 * @returns the words
 */
function nameOf(order: number): string {
  const laid = layout.value.find(one => one.order === order)
  const letter = letterOf(order)
  if (rover.value) {
    return t(`motors.rover.${order}`)
  }

  return laid === undefined
    ? t('motors.name', { letter })
    : t('motors.nameOf', { letter, motor: laid.motor, turn: t(`motors.turn.${laid.turn === '?' ? 'none' : laid.turn}`) })
}

/** The throttles the motors idle at. */
const spins = computed(() => ['MOT_SPIN_ARM', 'MOT_SPIN_MIN', 'Q_M_SPIN_ARM', 'Q_M_SPIN_MIN'].filter(name => params.has(name)))

onBeforeUnmount(() => {
  propsOff.value = false
})
</script>

<style lang="postcss" scoped>
.motor-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-height: 0;
  padding: var(--space-4) var(--space-6);
  overflow: auto;
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.title {
  margin: 0;
  font-size: var(--font-size-lg);
  font-weight: 600;
}

.test {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
  gap: var(--space-4) var(--space-6);
  max-width: 1000px;
}

.part,
.motors {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.motors {
  gap: var(--space-2);
  align-items: stretch;
  max-width: 320px;
}

.fields {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-4);
}

.number {
  display: grid;
  grid-template-columns: max-content 5em;
  gap: var(--space-2);
  align-items: center;
  font-size: var(--font-size-sm);
}

.note {
  margin: 0;
  color: var(--color-text-muted);
}
</style>
