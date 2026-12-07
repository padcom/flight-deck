<template>
  <div v-for="(axis, i) in AXES" :key="axis" class="servo" :data-servo="axis">
    <label>
      <span>{{ t(`setup.trackerServo.${axis}`) }}</span>
      <NumberInput v-model="pulses[axis]" />
    </label>
    <CommandButton
      command="vehicle.servo" :args="{ channel: i + 1, pulse: Number(pulses[axis]) }" :label="t('setup.trackerServo.test')"
      icon-position="none"
    />
  </div>
</template>

<script setup lang="ts">
// The servos of an antenna tracker that is a vehicle, moved to try them.
import { NumberInput } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { reactive } from 'vue'
import { useI18n } from 'vue-i18n'

const AXES = ['yaw', 'pitch'] as const

const { t } = useI18n()
const pulses = reactive<Record<typeof AXES[number], number | null>>({ yaw: 1500, pitch: 1500 })
</script>

<style lang="postcss" scoped>
.servo,
.servo label {
  display: flex;
  gap: var(--space-3);
  align-items: center;
}
</style>
