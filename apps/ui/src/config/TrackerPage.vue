<template>
  <ToolPage :title="title" screen="TrackerUI">
    <p class="note">{{ t('tracker.help') }}</p>
    <p v-if="setup.place" class="note">
      {{ t('tracker.place', { lat: setup.place.lat.toFixed(6), lon: setup.place.lon.toFixed(6) }) }}
    </p>
    <label class="field">
      <span>{{ t('tracker.kind') }}</span>
      <Select
        :model-value="setup.kind" :options="kinds" :disabled="state.on"
        @update:model-value="kind => edit({ kind: kind as TrackerSetup['kind'] })"
      />
    </label>
    <PortFields :port="{ path: setup.path, baud: setup.baud }" :disabled="state.on" @update:port="port => edit(port)" />
    <div class="wide axes">
      <fieldset v-for="axis in AXES" :key="axis" class="axis" :disabled="state.on" :data-axis="axis">
        <legend>{{ t(`tracker.${axis}`) }}</legend>
        <label v-for="name in FIELDS" :key="name" class="field">
          <span>{{ t(`tracker.field.${name}`) }}</span>
          <NumberInput
            :model-value="setup[axis][name]" :disabled="state.on"
            @update:model-value="value => edit({ [axis]: { ...setup[axis], [name]: value ?? 0 } })"
          />
        </label>
        <Checkbox
          :model-value="setup[axis].reverse" :disabled="state.on"
          @update:model-value="reverse => edit({ [axis]: { ...setup[axis], reverse } })"
        >
          {{ t('tracker.reverse') }}
        </Checkbox>
      </fieldset>
    </div>
    <div class="actions">
      <CommandButton command="tracker.start" look="primary" icon-position="none" />
      <CommandButton command="tracker.stop" icon-position="none" />
      <CommandButton v-if="state.on" command="tracker.find" icon-position="none" />
      <CommandButton v-if="setup.place" command="tracker.home" icon-position="none" />
    </div>
    <div v-for="axis in state.on ? AXES : []" :key="axis" class="actions" :data-trim="axis">
      <span>{{ t('tracker.trimNow', { axis: t(`tracker.${axis}`), trim: setup[axis].trim }) }}</span>
      <CommandButton
        v-for="degrees in STEPS" :key="degrees" command="tracker.trim" :args="{ axis, degrees }"
        :label="`${degrees > 0 ? '+' : '−'}${Math.abs(degrees)}°`" icon-position="none"
      />
    </div>
    <p role="status" data-testid="tracker-state">{{ status }}</p>
  </ToolPage>
</template>

<script setup lang="ts">
// Mission Planner's Antenna Tracker: a pan and tilt mount on a serial port that turns to the vehicle.
import type { TrackerSetup, TrackerState } from '@flight-deck/contract'
import { Checkbox, NumberInput, Select } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'
import PortFields from './PortFields.vue'
import ToolPage from './ToolPage.vue'

defineProps<{
  /** Its title. */
  title: string
}>()

const AXES = ['pan', 'tilt'] as const
const STEPS = [-10, -1, 1, 10] as const
const FIELDS = ['range', 'pulses', 'centre', 'trim', 'speed', 'accel'] as const
const { t } = useI18n()
const { setup, state } = useTools().tracker
const kinds = (['maestro', 'ardutracker', 'degrees'] as const).map(value => ({ value, label: t(`tracker.kinds.${value}`) }))

/**
 * How it goes while it follows the vehicle.
 *
 * @param now its state
 * @returns the words
 */
function following(now: TrackerState): string {
  const { pan, tilt } = now
  if (now.finding === true) {
    return t('tracker.finding')
  }

  return pan === null || tilt === null ? t('tracker.waiting') : t('tracker.on', { pan: pan.toFixed(0), tilt: tilt.toFixed(0) })
}

const status = computed(() => {
  const { on, reasonKey, reasonParams } = state.value
  const why = reasonKey === undefined ? '' : t(reasonKey, reasonParams ?? {})

  return on ? following(state.value) : `${t('tracker.off')} ${why}`
})

/**
 * Changes what is typed.
 *
 * @param change what changes
 */
function edit(change: Partial<TrackerSetup>): void {
  setup.value = { ...setup.value, ...change }
}
</script>

<style lang="postcss" scoped>
.axes {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
  gap: var(--space-4);
}

.axes :deep(.field) {
  grid-template-columns: minmax(0, 1fr) 7em;
  font-size: var(--font-size-sm);
}

.axes :deep(.kit-input) {
  min-height: 30px;
  padding-block: 0;
}

.axis {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
  margin: 0;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-md);
}
</style>
