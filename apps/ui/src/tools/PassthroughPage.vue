<template>
  <ToolPage :title="t('tools.tab.passthrough')" screen="GPS passthrough">
    <p class="note">{{ t('passthrough.help') }}</p>
    <label class="field">
      <span>{{ t('passthrough.device') }}</span>
      <Select
        :model-value="String(form.device)" :options="devices" :disabled="state.on" data-testid="passthrough-device"
        @update:model-value="device => edit({ device: Number(device) })"
      />
    </label>
    <label class="field">
      <span>{{ t('passthrough.baud') }}</span>
      <NumberInput :model-value="form.baud" :disabled="state.on" @update:model-value="baud => edit({ baud: baud ?? 0 })" />
    </label>
    <label class="field">
      <span>{{ t('passthrough.port') }}</span>
      <NumberInput :model-value="form.port" :disabled="state.on" @update:model-value="port => edit({ port: port ?? 5001 })" />
    </label>
    <div class="actions">
      <CommandButton command="passthrough.start" look="primary" icon-position="none" />
      <CommandButton command="passthrough.stop" icon-position="none" />
    </div>
    <p v-if="state.on" role="status" data-testid="passthrough-status">
      {{ t('passthrough.going', { port: form.port, from: state.fromVehicle, to: state.toVehicle }) }}
    </p>
  </ToolPage>
</template>

<script setup lang="ts">
// Mission Planner's GPS passthrough: a program on this computer talks to the vehicle's GPS.
import { NumberInput, Select } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'
import ToolPage from '../config/ToolPage.vue'

const { t } = useI18n()
const { passthrough: state, passthroughForm: form } = useTools().around
/** The vehicle's serial ports (SERIAL_CONTROL_DEV): its GPS's, and SERIAL1 on. */
const devices = [
  { value: '2', label: t('passthrough.gps', { number: 1 }) },
  { value: '3', label: t('passthrough.gps', { number: 2 }) },
  ...Array.from({ length: 9 }, (_, i) => ({ value: String(101 + i), label: t('passthrough.serial', { number: i + 1 }) })),
]

/**
 * Changes what is to be passed on.
 *
 * @param change the change
 */
function edit(change: Partial<typeof form.value>): void {
  form.value = { ...form.value, ...change }
}
</script>
