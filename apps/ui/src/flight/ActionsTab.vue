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
          v-for="mode in copter ? COPTER_MODES : []"
          :key="mode.number"
          command="vehicle.mode"
          :args="{ mode: mode.number }"
          :label="t(mode.labelKey)"
          icon-position="none"
        />
      </div>
      <div class="buttons">
        <Select v-model="chosen" :options="modes" :aria-label="t('cmd.vehicle.modeArg')" data-testid="mode-select" />
        <CommandButton
          command="vehicle.mode" :args="{ mode: Number(chosen) }" :label="t('flight.actions.setMode')" icon-position="none"
        />
      </div>
    </section>
    <section v-for="group in GROUPS" :key="group.id" class="group">
      <h3 class="group-title">{{ t(`flight.actions.${group.id}`) }}</h3>
      <div class="buttons">
        <CommandButton v-for="id in group.commands" :key="id" :command="id" icon-position="none" />
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
// The Actions view: arm, disarm, take off and the common flight modes, each a button that is a command (it says why it can't
// run, and runs through `invoke`, with its confirmation).
import { CommandButton } from '@flight-deck/ui-commands'
import { useI18n } from 'vue-i18n'
import { modeFamilyOf } from '@flight-deck/contract'
import { Select } from '@flight-deck/design'
import { computed, ref } from 'vue'
import { useVehicle } from '../backend/vehicle'
import { COPTER_MODES, modesOf } from '../commands/vehicle'

/** The other actions, by what they are for. */
const GROUPS = [
  {
    id: 'mission',
    commands: ['vehicle.missionStart',
      'vehicle.missionRestart',
      'vehicle.missionCurrent.ask',
      'mission.resume.ask',
      'vehicle.pause',
      'vehicle.continue'],
  },
  {
    id: 'flying',
    commands: [
      'vehicle.altitude.ask',
      'vehicle.speed.ask',
      'vehicle.loiterRadius.ask',
      'vehicle.goto.ask',
      'vehicle.homeHere',
      'map.clearTrack',
    ],
  },
  {
    id: 'ground',
    commands: [
      'vehicle.prearm',
      'vehicle.calibrateGyro',
      'vehicle.calibrateBaro',
      'vehicle.reboot',
      'link.telemetry',
      'vehicle.emergencyStop',
    ],
  },
  {
    id: 'more',
    commands: [
      'vehicle.safetyOn',
      'vehicle.safetyOff',
      'vehicle.aux.ask',
      'vehicle.forceArm',
      'vehicle.batteryReset',
      'vehicle.jumpTag.ask',
      'vehicle.abortLanding',
      'vehicle.engineStart',
      'vehicle.engineStop',
      'vehicle.parachute',
      'vehicle.terminate',
      'vehicle.note.ask',
      'vehicle.clock',
      'vehicle.highLatencyOn',
      'vehicle.highLatencyOff',
      'vehicle.formatCard',
    ],
  },
]
const { t } = useI18n()
const vehicle = useVehicle()
const copter = computed(() => modeFamilyOf(vehicle.state.value.heartbeat?.type ?? 2) === 'copter')
const modes = computed(() => modesOf({ vehicle, say: key => t(key) })
  .map(({ value, label }) => ({ value: String(value), label })))
const chosen = ref('0')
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
