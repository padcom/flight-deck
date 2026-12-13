<template>
  <ToolPage :title="t('tools.tab.remoteId')" screen="OpenDroneID">
    <p class="note">{{ t('remoteId.help') }}</p>
    <label v-for="field in TEXTS" :key="field.id" class="field">
      <span>{{ t(`remoteId.${field.id}`) }}</span>
      <TextInput
        :model-value="form[field.id]" :maxlength="field.most" :disabled="state.on" :data-remote-id="field.id"
        @update:model-value="text => edit({ [field.id]: text })"
      />
    </label>
    <p class="note">{{ t('remoteId.privateKey') }}</p>
    <label v-for="field in CHOICES" :key="field.id" class="field">
      <span>{{ t(`remoteId.${field.id}`) }}</span>
      <Select
        :model-value="String(form[field.id])" :options="optionsOf(field.id, field.values)" :disabled="state.on"
        :data-remote-id="field.id" @update:model-value="value => edit({ [field.id]: Number(value) })"
      />
    </label>
    <label class="field">
      <span>{{ t('remoteId.from') }}</span>
      <Select
        :model-value="form.from" :options="froms" :disabled="state.on" data-remote-id="from"
        @update:model-value="from => edit({ from: from as RemoteIdForm['from'] })"
      />
    </label>
    <PortFields v-if="form.from === 'gps'" :port="form.gps" :disabled="state.on" @update:port="gps => edit({ gps })" />
    <template v-else>
      <label v-for="id in PLACE" :key="id" class="field">
        <span>{{ t(`remoteId.${id}`) }}</span>
        <NumberInput
          :model-value="form[id]" :disabled="state.on" :data-remote-id="id"
          @update:model-value="value => edit({ [id]: value ?? 0 })"
        />
      </label>
    </template>
    <div class="actions">
      <CommandButton command="remoteId.start" look="primary" icon-position="none" />
      <CommandButton command="remoteId.stop" icon-position="none" />
      <CommandButton command="remoteId.emergency" icon-position="none" />
      <CommandButton command="remoteId.calm" icon-position="none" />
    </div>
    <p role="status" data-testid="remote-id-arm" :class="{ bad: state.arm !== null && !state.arm.good }">{{ arm }}</p>
    <p v-if="state.on" role="status" data-testid="remote-id-place">{{ place }}</p>
    <p v-if="state.emergency" role="alert" class="bad">{{ t('remoteId.declared') }}</p>
  </ToolPage>
</template>

<script setup lang="ts">
// Remote ID (Mission Planner's Open Drone ID): what the vehicle's transmitter is to send, and what it says of arming.
import { NumberInput, Select, TextInput } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RemoteIdForm } from '../backend/remoteId'
import { useTools } from '../backend/tools'
import PortFields from '../config/PortFields.vue'
import ToolPage from '../config/ToolPage.vue'

/** The texts, and how long each may be. */
const TEXTS = [{ id: 'id', most: 20 }, { id: 'operatorId', most: 20 }, { id: 'description', most: 23 }] as const

/** The choices, and how many values each has from its first on. */
const CHOICES = [
  { id: 'idType', values: [1, 2, 3, 4] },
  { id: 'uaType', values: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] },
  { id: 'euCategory', values: [0, 1, 2, 3] },
  { id: 'euClass', values: [0, 1, 2, 3, 4, 5, 6, 7] },
] as const

const PLACE = ['lat', 'lon', 'alt'] as const

const { t } = useI18n()
const { form, state } = useTools().remoteId
const froms = computed(() => ['gps', 'fixed'].map(value => ({ value, label: t(`remoteId.froms.${value}`) })))
const arm = computed(() => {
  if (state.value.arm === null) {
    return t('remoteId.silent')
  }

  return state.value.arm.good ? t('remoteId.ready') : t('remoteId.notReady', { error: state.value.arm.error })
})
const place = computed(() => (state.value.place === null
  ? t('remoteId.noPlace')
  : t('remoteId.place', { lat: state.value.place.lat.toFixed(5), lon: state.value.place.lon.toFixed(5) })))

/**
 * The options of a choice.
 *
 * @param id the choice
 * @param values its values
 * @returns the options
 */
function optionsOf(id: string, values: readonly number[]): { value: string, label: string }[] {
  return values.map(value => ({ value: String(value), label: t(`remoteId.${id}s.${value}`) }))
}

/**
 * Changes the form.
 *
 * @param change what changes
 */
function edit(change: Partial<RemoteIdForm>): void {
  form.value = { ...form.value, ...change }
}
</script>

<style lang="postcss" scoped>
.bad {
  color: var(--color-error);
}
</style>
