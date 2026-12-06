<template>
  <ToolPage :title="title" screen="ConfigHWBT">
    <p class="note">{{ t('bluetooth.help') }}</p>
    <label class="field">
      <span>{{ t('ports.port') }}</span>
      <Select :model-value="setup.path" :options="paths" :disabled="busy" @update:model-value="path => edit({ path })" />
    </label>
    <label class="field">
      <span>{{ t('bluetooth.name') }}</span>
      <TextInput :model-value="setup.name" :disabled="busy" maxlength="20" @update:model-value="name => edit({ name })" />
    </label>
    <label class="field">
      <span>{{ t('bluetooth.pin') }}</span>
      <TextInput :model-value="setup.pin" :disabled="busy" maxlength="4" @update:model-value="pin => edit({ pin })" />
    </label>
    <label class="field">
      <span>{{ t('ports.baud') }}</span>
      <Select
        :model-value="String(setup.moduleBaud)" :options="bauds" :disabled="busy"
        @update:model-value="baud => edit({ moduleBaud: Number(baud) })"
      />
    </label>
    <div class="actions">
      <CommandButton command="bluetooth.setup" look="primary" icon-position="none" />
      <span class="note" role="status">{{ busy ? t('bluetooth.busy') : '' }}</span>
    </div>
  </ToolPage>
</template>

<script setup lang="ts">
// Mission Planner's Bluetooth Setup: the name, PIN and speed of an HC-05 or HC-06 module on a serial port.
import type { BluetoothSetup } from '@flight-deck/contract'
import { Select, TextInput } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'
import ToolPage from './ToolPage.vue'

defineProps<{
  /** Its title. */
  title: string
}>()

const { t } = useI18n()
const tools = useTools()
const { setup, busy } = tools.bluetooth
onMounted(() => tools.list())
const paths = computed(() => [
  { value: '', label: t('ports.choose') }, ...tools.ports.value.map(({ path }) => ({ value: path, label: path })),
])
const bauds = [1200, 2400, 4800, 9600, 19_200, 38_400, 57_600, 115_200].map(b => ({ value: String(b), label: String(b) }))

/**
 * Changes what is typed.
 *
 * @param change what changes
 */
function edit(change: Partial<BluetoothSetup>): void {
  setup.value = { ...setup.value, ...change }
}
</script>
