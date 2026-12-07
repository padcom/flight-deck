<template>
  <div class="servo-tab">
    <p class="note">{{ t('flight.servo.note') }}</p>
    <div v-for="{ channel, id, kept, label } in servos" :key="id" class="row" :data-servo="channel">
      <span class="name">{{ label }}</span>
      <TextInput
        class="own"
        :model-value="kept.name" :placeholder="t('flight.servo.name')" :aria-label="t('flight.servo.nameOf', { label })"
        @update:model-value="name => edit(id, { name })"
      />
      <span class="pulse">{{ state.values[`servo${channel}`] ?? '—' }}</span>
      <NumberInput
        v-for="end in ENDS" :key="end" class="end" :model-value="kept[end]" :min="500" :max="2500" :data-servo-end="end"
        :aria-label="t(`flight.servo.${end}Of`, { label })" @update:model-value="value => setEnd(id, end, value)"
      />
      <div class="buttons">
        <CommandButton
          v-for="[name, pulse] in pulsesOf(kept)" :key="name" command="vehicle.servo" :args="{ channel, pulse }"
          :label="t(`flight.servo.${name}`)" icon-position="none"
        />
        <CommandButton
          command="vehicle.servoRepeat" :args="{ channel, low: kept.low, high: kept.high }" :label="t('flight.servo.repeat')"
          icon-position="none"
        />
      </div>
    </div>
    <div v-for="{ relay, id, kept, label } in relays" :key="id" class="row" :data-relay="relay">
      <span class="name">{{ label }}</span>
      <TextInput
        class="own"
        :model-value="kept.name" :placeholder="t('flight.servo.name')" :aria-label="t('flight.servo.nameOf', { label })"
        @update:model-value="name => edit(id, { name })"
      />
      <CommandButton
        v-for="on in [true, false]" :key="String(on)" command="vehicle.relay" :args="{ relay, on }"
        :label="t(on ? 'flight.servo.on' : 'flight.servo.off')" icon-position="none"
      />
      <CommandButton command="vehicle.relayRepeat" :args="{ relay }" :label="t('flight.servo.repeat')" icon-position="none" />
    </div>
  </div>
</template>

<script setup lang="ts">
// The Servo view, Mission Planner's Servo/Relay tab: the outputs a mission may set, put low, in the middle or high, or low, high
// and low again, and the relays. The user names them, and says how far each output goes.
import { NumberInput, TextInput } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useVehicle } from '../backend/vehicle'
import { type Kept, keptServos, servoOf } from './servos'

const CHANNELS = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]
const RELAYS = [0, 1, 2, 3, 4, 5]
const ENDS = ['low', 'high'] as const
const { t } = useI18n()
const { state } = useVehicle()
const all = keptServos(localStorage)

const servos = computed(() => CHANNELS.map(channel => {
  const [id, label] = [`servo${channel}`, t('flight.servo.channel', { channel })]

  return { channel, id, label, kept: servoOf(all.value, id) }
}))
const relays = computed(() => RELAYS.map(relay => {
  const [id, label] = [`relay${relay}`, t('flight.servo.relay', { relay })]

  return { relay, id, label, kept: servoOf(all.value, id) }
}))

/**
 * Where an output can be put.
 *
 * @param kept what is kept of it
 * @returns the places' names and pulses (µs)
 */
function pulsesOf(kept: Kept): [name: string, pulse: number][] {
  return [['low', kept.low], ['middle', Math.round((kept.low + kept.high) / 2)], ['high', kept.high]]
}

/**
 * Changes what is kept of one.
 *
 * @param id which
 * @param change the change
 */
function edit(id: string, change: Partial<Kept>): void {
  all.value = { ...all.value, [id]: { ...servoOf(all.value, id), ...change } }
}

/**
 * Sets how far an output goes.
 *
 * @param id which
 * @param end which end
 * @param pulse how far (µs)
 */
function setEnd(id: string, end: typeof ENDS[number], pulse: number | null): void {
  if (pulse !== null) {
    edit(id, { [end]: Math.round(pulse) })
  }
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

.row,
.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  align-items: center;
}

.row {
  padding-bottom: var(--space-2);
  border-bottom: 1px solid var(--color-border);
}

.row .own {
  width: 110px;
}

.row .end {
  width: 80px;
}

.name {
  min-width: 80px;
}

.pulse {
  min-width: 50px;
  font-family: var(--font-mono);
}
</style>
