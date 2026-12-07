<template>
  <div class="servo-tab">
    <p class="note">{{ t('flight.servo.note') }}</p>
    <div class="ends">
      <label v-for="name in ENDS" :key="name">{{ t(`flight.servo.${name}`) }}
        <NumberInput :model-value="pulses[name]" :data-servo-end="name" @update:model-value="value => set(name, value)" />
      </label>
    </div>
    <div v-for="channel in CHANNELS" :key="channel" class="row" :data-servo="channel">
      <span class="name">{{ t('flight.servo.channel', { channel }) }}</span>
      <span class="pulse">{{ state.values[`servo${channel}`] ?? '—' }}</span>
      <CommandButton
        v-for="name in ENDS" :key="name" command="vehicle.servo" :args="{ channel, pulse: pulses[name] }"
        :label="t(`flight.servo.${name}`)" icon-position="none"
      />
    </div>
    <div v-for="relay in RELAYS" :key="`relay-${relay}`" class="row" :data-relay="relay">
      <span class="name">{{ t('flight.servo.relay', { relay }) }}</span>
      <CommandButton
        v-for="on in [true, false]" :key="String(on)" command="vehicle.relay" :args="{ relay, on }"
        :label="t(on ? 'flight.servo.on' : 'flight.servo.off')" icon-position="none"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
// The Servo view, Mission Planner's Servo/Relay tab: the outputs a mission may set, put low, in the middle or high,
// and the relays.
import { NumberInput } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { reactive } from 'vue'
import { useI18n } from 'vue-i18n'
import { useVehicle } from '../backend/vehicle'

const CHANNELS = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]
const RELAYS = [0, 1, 2, 3]
const ENDS = ['low', 'middle', 'high'] as const
const { t } = useI18n()
const { state } = useVehicle()
const pulses = reactive({ low: 1100, middle: 1500, high: 1900 })

/**
 * Sets a pulse the buttons send.
 *
 * @param name which
 * @param value µs (nothing is kept as it was)
 */
function set(name: typeof ENDS[number], value: number | null): void {
  pulses[name] = value === null ? pulses[name] : Math.round(value)
}
</script>

<style lang="postcss" scoped>
.servo-tab {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3);
}

.note {
  margin: 0;
  color: var(--color-text-muted);
}

.ends,
.row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  align-items: center;
}

.ends label {
  display: grid;
  width: 90px;
}

.name {
  min-width: 80px;
}

.pulse {
  min-width: 50px;
  font-family: var(--font-mono);
}
</style>
