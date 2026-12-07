<template>
  <section class="cal-page" :aria-label="title" data-screen="ConfigAccelerometerCalibration">
    <header class="head">
      <h2 class="title">{{ title }}</h2>
    </header>
    <div class="block">
      <h3 class="label">{{ t('setup.accel.fullTitle') }}</h3>
      <p class="note">{{ t('setup.accel.fullHelp') }}</p>
      <ol class="positions" :aria-label="t('setup.accel.positionsLabel')" data-testid="accel-positions">
        <li
          v-for="p in ACCEL_POSITIONS"
          :key="p.position"
          class="position"
          :class="positionMark(state, p.position)"
          :data-position="p.position"
          :data-state="positionMark(state, p.position)"
          :aria-current="positionMark(state, p.position) === 'current' ? 'step' : undefined"
        >
          <span class="number" aria-hidden="true">{{ positionMark(state, p.position) === 'done' ? '✓' : p.position }}</span>
          <span>{{ t(`setup.accel.position.${p.key}`) }}</span>
          <span class="visually-hidden">{{ t(`setup.accel.mark.${positionMark(state, p.position)}`) }}</span>
        </li>
      </ol>
      <p class="status" :class="state.phase" data-testid="accel-status" :data-phase="state.phase" role="status">{{ status }}</p>
      <div class="actions">
        <CommandButton command="cal.accel.start" look="primary" icon-position="none" />
        <CommandButton command="cal.accel.next" look="flight" icon-position="none" />
        <CommandButton command="cal.accel.cancel" icon-position="none" />
      </div>
      <p class="note">{{ t('setup.accel.cancelNote') }}</p>
    </div>
    <div class="block">
      <h3 class="label">{{ t('setup.accel.levelTitle') }}</h3>
      <p class="note">{{ t('setup.accel.levelHelp') }}</p>
      <div class="actions">
        <CommandButton command="cal.accel.level" icon-position="none" />
      </div>
    </div>
    <div class="block">
      <h3 class="label">{{ t('setup.accel.simpleTitle') }}</h3>
      <p class="note">{{ t('setup.accel.simpleHelp') }}</p>
      <div class="actions">
        <CommandButton command="cal.accel.simple" icon-position="none" />
        <CommandButton command="vehicle.trustAccel" icon-position="none" />
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
// Mission Planner's Accel Calibration page (ConfigAccelerometerCalibration): the full calibration, where the VEHICLE asks for
// each of six positions in turn (the one asked for now is lit, with its words under the list) and the user says when the
// vehicle is there and still (Done, next), until the vehicle says it succeeded or failed (and why); the level (the board's
// trim), and the simple one-position calibration. Every button is a command (commands/calibration.ts); the backend runs the
// calibration (cal.accel.*), refused while armed or while another runs.
import { CommandButton } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCalibration } from '../backend/calibration'
import { ACCEL_POSITIONS, accelWords, positionMark } from './accelCal'

defineProps<{
  /** Its title. */
  title: string
}>()

const { t } = useI18n()
const calibration = useCalibration()
const state = computed(() => calibration.accel.value)
const status = computed(() => {
  const { key, where } = accelWords(state.value)
  const why = state.value.reasonKey === undefined ? '' : t(state.value.reasonKey, state.value.reasonParams ?? {})

  return t(key, { where: t(where), why, count: state.value.done.length })
})
</script>

<style lang="postcss" scoped>
.cal-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  min-height: 0;
  padding: var(--space-4) var(--space-6);
  overflow: auto;
}

.title {
  margin: 0;
  font-size: var(--font-size-lg);
  font-weight: 600;
}

.block {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  max-width: 720px;
}

.label {
  margin: 0;
  font-size: var(--font-size-md);
  font-weight: 600;
}

.note {
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
  white-space: pre-line;
}

.positions {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-2);
  padding: 0;
  margin: 0;
  list-style: none;
}

.position {
  display: flex;
  gap: var(--space-2);
  align-items: center;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
}

.position.current {
  background: var(--color-accent-soft);
  border-color: var(--color-accent);
  box-shadow: inset 3px 0 0 var(--color-accent);
}

.position.done {
  color: var(--color-text-muted);
}

.number {
  display: inline-grid;
  place-items: center;
  width: 1.5em;
  height: 1.5em;
  font-variant-numeric: tabular-nums;
  border: 1px solid currentcolor;
  border-radius: 50%;
}

.status {
  margin: 0;
  font-size: var(--font-size-md);
  font-weight: 500;
}

.status.success {
  color: var(--color-ok);
}

.status.failed {
  color: var(--color-error);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
</style>
