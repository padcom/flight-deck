<template>
  <section class="sik-page" :aria-label="title" data-screen="Sikradio">
    <h2 class="title">{{ title }}</h2>
    <p class="note">{{ t('sik.help') }}</p>
    <PortFields :port="sik.port.value" :disabled="busy" @update:port="chosen => (sik.port.value = chosen)" />
    <div class="actions">
      <CommandButton command="sik.load" look="primary" icon-position="none" />
      <span class="note" role="status">{{ busy ? t('sik.busy') : '' }}</span>
    </div>
    <div class="actions">
      <CommandButton command="sik.update" icon-position="none" />
      <CommandButton command="sik.updateFile" icon-position="none" />
    </div>
    <div v-if="updating !== null" data-testid="sik-updating" :data-phase="updating.phase">
      <ProgressBar v-if="updating.phase === 'writing'" :value="updating.done * 100" :label="t('sik.update.writing')" />
      <p role="status">{{ t(`sik.update.${updating.phase}`) }} {{ why }}</p>
    </div>
    <template v-if="radios !== null">
      <p class="note" data-testid="sik-signal">{{ radios.signal }}</p>
      <p v-if="radios.remote === null" class="note">{{ t('sik.alone') }}</p>
      <Banner v-if="unlike.length > 0" tone="warn">{{ t('sik.unlike', { names: unlike.join(', ') }) }}</Banner>
      <table class="settings">
        <thead>
          <tr>
            <th scope="col">{{ t('sik.setting') }}</th>
            <th v-for="{ end, side } in sides" :key="end" scope="col">{{ t(`sik.${end}`, { version: side.version }) }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="name in names" :key="name" :data-setting="name">
            <th scope="row">{{ name }}</th>
            <td v-for="{ end, side } in sides" :key="end">
              <NumberInput
                v-if="idOf(side, name) !== undefined"
                :model-value="settingOf(side, typed[end], name) ?? null"
                :aria-label="`${name}, ${t(`sik.${end}`, { version: '' })}`"
                :disabled="busy || name === 'FORMAT'"
                :data-sik="end"
                @update:model-value="value => sik.type(end, idOf(side, name)!, value)"
              />
            </td>
          </tr>
        </tbody>
      </table>
      <div class="actions">
        <CommandButton command="sik.save" look="primary" icon-position="none" />
        <CommandButton command="sik.copy" icon-position="none" />
        <CommandButton command="sik.key.ask" icon-position="none" />
        <CommandButton command="sik.reset" icon-position="none" />
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
// Mission Planner's Sik Radio: the settings of the telemetry radio on a serial port and of the one it talks to, side by side, as
// the radios list them. The buttons are commands (commands/sik.ts); the backend talks to the radios (sik.*).
import type { SikSide } from '@flight-deck/contract'
import { Banner, NumberInput, ProgressBar } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { SHARED_SETTINGS, type SikEnd, settingOf } from '../backend/sik'
import { useTools } from '../backend/tools'
import PortFields from './PortFields.vue'

defineProps<{
  /** Its title. */
  title: string
}>()

const { t } = useI18n()
const { sik } = useTools()
const { radios, typed, busy, updating } = sik

const why = computed(() => {
  const { reasonKey = 'sik.update.nothing', reasonParams = {} } = { ...updating.value }

  return t(reasonKey, reasonParams)
})

/** The radios there are. */
const sides = computed(() => (['local', 'remote'] as SikEnd[]).flatMap(end => {
  const side = radios.value?.[end] ?? null

  return side === null ? [] : [{ end, side }]
}))
const names = computed(() => {
  const settings = sides.value.flatMap(({ side }) => side.settings)

  return [...new Set(settings.map(s => s.name))]
})
/**
 * What a setting is to be on the radios.
 *
 * @param name the setting
 * @returns the different values
 */
function valuesOf(name: string): Set<number> {
  return new Set(sides.value.flatMap(({ end, side }) => settingOf(side, typed.value[end], name) ?? []))
}

/**
 * A setting's number.
 *
 * @param side the radio
 * @param name the setting
 * @returns its number, or undefined when the radio has none of that name
 */
function idOf(side: SikSide, name: string): number | undefined {
  return side.settings.find(setting => setting.name === name)?.id
}

/** The settings that must be alike and are not. */
const unlike = computed(() => names.value.filter(name => SHARED_SETTINGS.has(name) && valuesOf(name).size > 1))
</script>

<style lang="postcss" scoped>
.sik-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  min-height: 0;
  padding: var(--space-4) var(--space-6);
  overflow: auto;
}

.sik-page > * {
  max-width: 760px;
}

.title {
  margin: 0;
  font-size: var(--font-size-lg);
  font-weight: 600;
}

.note {
  margin: 0;
  color: var(--color-text-muted);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  align-items: center;
}

.settings {
  border-collapse: collapse;
}

.settings th {
  font-weight: 500;
  text-align: left;
}

.settings th,
.settings td {
  padding: var(--space-1) var(--space-3) var(--space-1) 0;
}
</style>
