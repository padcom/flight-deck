<template>
  <ToolPage :title="title" screen="ConfigHWESP8266">
    <p class="note">{{ t('esp.help') }}</p>
    <div class="actions">
      <CommandButton command="esp.load" look="primary" icon-position="none" />
      <span class="note" role="status">{{ busy ? t('esp.reason.busy') : '' }}</span>
    </div>
    <template v-if="settings !== null">
      <label v-for="name in TEXTS" :key="name" class="field">
        <span>{{ t(`esp.${name}`) }}</span>
        <TextInput
          :model-value="settings[name]" :type="SECRET.has(name) ? 'password' : 'text'" maxlength="16" :disabled="busy"
          :data-esp="name" @update:model-value="value => edit({ [name]: value })"
        />
      </label>
      <label v-for="name in NUMBERS" :key="name" class="field">
        <span>{{ t(`esp.${name}`) }}</span>
        <NumberInput
          :model-value="settings[name]" :disabled="busy" :data-esp="name"
          @update:model-value="value => edit({ [name]: value ?? 0 })"
        />
      </label>
      <label class="field">
        <span>{{ t('esp.mode') }}</span>
        <Select
          :model-value="String(settings.mode)" :options="modes" :disabled="busy"
          @update:model-value="mode => edit({ mode: Number(mode) })"
        />
      </label>
      <p class="note">{{ t('esp.plain') }}</p>
      <div class="actions">
        <CommandButton command="esp.save" icon-position="none" />
        <CommandButton command="esp.reset" icon-position="none" />
      </div>
    </template>
  </ToolPage>
</template>

<script setup lang="ts">
// Mission Planner's ESP8266 Setup: the network and the serial speed of the vehicle's WiFi bridge.
import type { EspSettings } from '@flight-deck/contract'
import { NumberInput, Select, TextInput } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'
import ToolPage from './ToolPage.vue'

defineProps<{
  /** Its title. */
  title: string
}>()

const TEXTS = ['ssid', 'password', 'stationSsid', 'stationPassword'] as const
const NUMBERS = ['channel', 'baud'] as const
const SECRET = new Set<string>(['password', 'stationPassword'])
const { t } = useI18n()
const { settings, busy } = useTools().esp
const modes = ['0', '1'].map(value => ({ value, label: t(`esp.modes.${value}`) }))

/**
 * Changes what is typed.
 *
 * @param change what changes
 */
function edit(change: Partial<EspSettings>): void {
  settings.value = settings.value === null ? null : { ...settings.value, ...change }
}
</script>
