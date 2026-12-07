<template>
  <template v-if="form.kind === 'serial'">
    <label class="field">
      <span>{{ t('rtk.base') }}</span>
      <Select
        :model-value="form.base" :options="kinds" :disabled="running" data-testid="rtk-base"
        @update:model-value="base => edit({ base: base as RtkForm['base'] })"
      />
    </label>
    <template v-if="form.base !== 'none'">
      <label class="field">
        <span>{{ t('rtk.receiver') }}</span>
        <Select
          :model-value="form.receiver" :options="receivers" :disabled="running" data-testid="rtk-receiver"
          @update:model-value="receiver => edit({ receiver: receiver as RtkForm['receiver'] })"
        />
      </label>
      <Checkbox
        v-if="form.receiver === 'ublox'" :model-value="form.setSpeed" :disabled="running"
        @update:model-value="setSpeed => edit({ setSpeed })"
      >
        {{ t('rtk.setSpeed') }}
      </Checkbox>
      <fieldset class="systems">
        <legend>{{ t('rtk.systems') }}</legend>
        <Checkbox
          v-for="system in RTK_SYSTEMS" :key="system" :model-value="form.messages.systems.includes(system)" :disabled="running"
          :data-system="system" @update:model-value="on => choose(system, on)"
        >{{ t(`rtk.system.${system}`) }}</Checkbox>
      </fieldset>
      <Checkbox
        v-if="form.receiver === 'ublox'" :model-value="form.messages.short" :disabled="running"
        @update:model-value="short => edit({ messages: { ...form.messages, short } })"
      >
        {{ t('rtk.short') }}
      </Checkbox>
    </template>
    <label v-for="name in fields" :key="name" class="field">
      <span>{{ t(`rtk.${name}`) }}</span>
      <NumberInput
        :model-value="form[name]" :disabled="running" :data-rtk="name"
        @update:model-value="value => edit({ [name]: value ?? 0 })"
      />
    </label>
    <p v-if="form.base !== 'none'" class="note">{{ t('rtk.baseNote') }}</p>
  </template>
  <p v-if="running && state.survey" role="status" data-testid="rtk-survey">{{ survey }}</p>
  <template v-if="state.base">
    <p data-testid="rtk-place">{{ t('rtk.place', placeOf(state.base)) }}</p>
    <label class="field">
      <span>{{ t('rtk.baseName') }}</span>
      <TextInput v-model="baseName" data-rtk="baseName" />
    </label>
    <div class="actions"><CommandButton command="rtk.baseSave" icon-position="none" /></div>
  </template>
  <section v-if="bases.length > 0">
    <h3>{{ t('rtk.saved') }}</h3>
    <ul class="list" data-testid="rtk-bases">
      <li v-for="(one, index) in bases" :key="index">
        <strong>{{ one.name }}</strong>
        <span>{{ t('rtk.savedPlace', placeOf(one)) }}</span>
        <CommandButton command="rtk.baseUse" :args="{ index }" icon-position="none" />
        <CommandButton command="rtk.baseRemove" :args="{ index }" icon-position="none" />
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
// The base of RTK: what a u-blox GPS is set up as, how it gets on, and the places saved.
import { Checkbox, NumberInput, Select, TextInput } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RtkSystem } from '@flight-deck/contract'
import { type RtkForm, RTK_SYSTEMS } from '../backend/toolStores'
import { useTools } from '../backend/tools'

defineProps<{
  /** Whether corrections are sent. */
  running: boolean
}>()

/** The numbers of each kind of base. */
const FIELDS = { none: [], survey: ['seconds', 'accuracy'], fixed: ['lat', 'lon', 'alt'] } as const

const { t } = useI18n()
const { form, state, bases, baseName } = useTools().rtk
const kinds = (['none', 'survey', 'fixed'] as const).map(value => ({ value, label: t(`rtk.bases.${value}`) }))
const receivers = (['ublox', 'septentrio', 'unicore'] as const).map(value => ({ value, label: t(`rtk.receivers.${value}`) }))
const fields = computed(() => FIELDS[form.value.base])
const survey = computed(() => {
  const now = state.value.survey ?? { seconds: 0, accuracy: 0, valid: false }

  return t(now.valid ? 'rtk.surveyed' : 'rtk.surveying', { seconds: now.seconds, accuracy: now.accuracy.toFixed(2) })
})

/**
 * A place, as words.
 *
 * @param place the place
 * @param place.lat its latitude
 * @param place.lon its longitude
 * @param place.alt its height
 * @returns the words
 */
function placeOf({ lat, lon, alt }: { lat: number, lon: number, alt: number }): Record<string, string> {
  return { lat: lat.toFixed(7), lon: lon.toFixed(7), alt: alt.toFixed(2) }
}

/**
 * Changes what is typed.
 *
 * @param change what changes
 */
function edit(change: Partial<RtkForm>): void {
  form.value = { ...form.value, ...change }
}

/**
 * Chooses a system of satellites, or not.
 *
 * @param system the system
 * @param on whether the base tells of it
 */
function choose(system: RtkSystem, on: boolean): void {
  const { messages } = form.value
  edit({ messages: { ...messages, systems: RTK_SYSTEMS.filter(one => (one === system ? on : messages.systems.includes(one))) } })
}
</script>

<style lang="postcss" scoped>
.systems {
  display: flex;
  gap: var(--space-4);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--color-border);
}

.list {
  padding: 0;
  list-style: none;
}

.list li {
  display: flex;
  gap: var(--space-4);
  align-items: center;
}
</style>
