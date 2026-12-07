<template>
  <Dialog v-if="devices" :title="t('ble.title')" @close="run('ble.cancel')">
    <p role="status">{{ t(devices.length === 0 ? 'ble.looking' : 'ble.help') }}</p>
    <ul class="devices">
      <li v-for="device in devices" :key="device.id">
        <Button :data-device="device.id" @click="run('ble.choose', { id: device.id })">{{ device.name || device.id }}</Button>
      </li>
    </ul>
    <template #actions>
      <Button data-initial-focus @click="run('ble.cancel')">{{ t('ble.cancel') }}</Button>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
// The choice of the Bluetooth LE device to connect to: those that are found, as they are.
import { Button, Dialog } from '@flight-deck/design'
import { useCommandRunner } from '@flight-deck/ui-commands'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'

const { t } = useI18n()
const run = useCommandRunner()
const { choosing: devices } = useTools().ble
</script>

<style lang="postcss" scoped>
.devices {
  display: grid;
  gap: var(--space-2);
  max-height: 50vh;
  padding: 0;
  overflow: auto;
  list-style: none;
}
</style>
