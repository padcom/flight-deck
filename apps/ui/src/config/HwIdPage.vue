<template>
  <section class="hwid-page" :aria-label="title" data-screen="ConfigHWIDs">
    <h2 class="title">{{ title }}</h2>
    <p v-if="devices.length === 0" class="note">{{ t('setup.hwId.none') }}</p>
    <table v-else class="devices">
      <thead>
        <tr>
          <th v-for="column in COLUMNS" :key="column" scope="col">{{ t(`setup.hwId.${column}`) }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="device in devices" :key="device.param" :data-device="device.param">
          <td v-for="column in COLUMNS" :key="column">{{ device[column] }}</td>
        </tr>
      </tbody>
    </table>
  </section>
</template>

<script setup lang="ts">
// Mission Planner's HW ID page (ConfigHWIDs): the sensors the vehicle found, from the device ids it keeps in its parameters.
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import { devicesOf } from './deviceIds'

defineProps<{
  /** Its title. */
  title: string
}>()

const COLUMNS = ['param', 'device', 'busType', 'bus', 'address', 'id'] as const

const { t } = useI18n()
const params = useParams()
const devices = computed(() => devicesOf(params.values.value.values()))
</script>

<style lang="postcss" scoped>
.hwid-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-height: 0;
  padding: var(--space-4) var(--space-6);
  overflow: auto;
}

.title {
  margin: 0;
  font-size: var(--font-size-lg);
  font-weight: 600;
}

.devices {
  align-self: flex-start;
  border-collapse: collapse;
}

.devices th,
.devices td {
  padding: var(--space-1) var(--space-3);
  text-align: left;
}

.devices th {
  font-size: var(--font-size-sm);
  font-weight: 500;
  color: var(--color-text-muted);
}

.note {
  margin: 0;
  color: var(--color-text-muted);
}
</style>
