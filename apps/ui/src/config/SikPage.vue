<template>
  <section class="sik-page" :aria-label="title" data-screen="Sikradio">
    <h2 class="title">{{ title }}</h2>
    <p class="note">{{ t('sik.help') }}</p>
    <PortFields
      :port="sik.port.value" :vehicle="[0, 1]" :disabled="busy || signal !== null"
      @update:port="chosen => (sik.port.value = chosen)"
    />
    <div class="actions">
      <CommandButton command="sik.load" look="primary" icon-position="none" />
      <CommandButton command="sik.save" icon-position="none" />
      <CommandButton command="sik.copy" icon-position="none" />
      <CommandButton command="sik.update" icon-position="none" />
      <CommandButton command="sik.reset" icon-position="none" />
      <CommandButton command="sik.updateFile" icon-position="none" />
      <CommandButton command="sik.key.ask" icon-position="none" />
      <CommandButton command="sik.randomKey" icon-position="none" />
      <CommandButton command="sik.mavlink" icon-position="none" />
      <CommandButton command="sik.lowLatency" icon-position="none" />
      <CommandButton :command="signal === null ? 'sik.watch' : 'sik.unwatch'" icon-position="none" />
      <span class="note" role="status">{{ busy ? t('sik.busy') : '' }}</span>
    </div>
    <div v-if="updating !== null" data-testid="sik-updating" :data-phase="updating.phase">
      <ProgressBar v-if="updating.phase === 'writing'" :value="updating.done * 100" :label="t('sik.update.writing')" />
      <p role="status">{{ t(`sik.update.${updating.phase}`) }} {{ why }}</p>
    </div>
    <LiveChart v-if="signal !== null" class="signal" :series="signal" :names="curves" together />
    <template v-if="radios !== null">
      <p class="note" data-testid="sik-signal">{{ radios.signal }}</p>
      <p v-if="radios.remote === null" class="note">{{ t('sik.alone') }}</p>
      <Banner v-if="unlike.length > 0" tone="warn">{{ t('sik.unlike', { names: unlike.join(', ') }) }}</Banner>
    </template>
    <div class="radios">
      <fieldset v-for="{ end, side } in sides" :key="end" :data-radio="end">
        <legend>{{ t(`sik.${end}`, { version: side?.version ?? '' }) }}</legend>
        <div class="settings">
          <label v-for="name in namesOf(side)" :key="name" class="setting" :data-setting="name">
            <span>{{ name }}</span>
            <Select
              v-if="side && choicesOf(side, end, name) !== null"
              :model-value="String(settingOf(side, typed[end], name))" :options="choicesOf(side, end, name)!"
              :disabled="busy" :data-sik="end"
              @update:model-value="value => sik.type(end, idOf(side, name)!, Number(value))"
            />
            <NumberInput
              v-else
              :model-value="side ? settingOf(side, typed[end], name) ?? null : null"
              :disabled="busy || side === null || name === 'FORMAT'"
              :data-sik="end"
              :title="rangeOf(side, name)"
              @update:model-value="value => side && sik.type(end, idOf(side, name)!, value)"
            />
          </label>
        </div>
        <p v-if="side?.key" class="note key">{{ t('sik.key', { key: side.key }) }}</p>
        <div class="actions">
          <CommandButton
            v-if="side && settingOf(side, {}, RC_OUT) === 1" command="sik.failsafe" :args="{ end }" icon-position="none"
          />
          <CommandButton command="sik.fileLoad" :args="{ end }" :label="t(`sik.file.load.${end}`)" icon-position="none" />
          <CommandButton command="sik.fileSave" :args="{ end }" :label="t(`sik.file.save.${end}`)" icon-position="none" />
        </div>
      </fieldset>
    </div>
  </section>
</template>

<script setup lang="ts">
// Mission Planner's Sik Radio: the settings of the telemetry radio on a serial port and of the one it talks to, side by side, as
// the radios list them. The buttons are commands (commands/sik.ts); the backend talks to the radios (sik.*).
import type { SikSetting, SikSide } from '@flight-deck/contract'
import { Banner, NumberInput, ProgressBar, Select } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed, defineAsyncComponent, onBeforeUnmount } from 'vue'
import { useI18n } from 'vue-i18n'
import { SHARED_SETTINGS, SIK_SETTINGS, type SikEnd, settingOf, sikChoices } from '../backend/sik'
import { useTools } from '../backend/tools'
import PortFields from './PortFields.vue'

defineProps<{
  /** Its title. */
  title: string
}>()

const LiveChart = defineAsyncComponent(() => import('../flight/LiveChart.vue'))

/** The setting that has a radio put RC out. */
const RC_OUT = 'GPO1_1R/COUT'

const { t } = useI18n()
const { sik } = useTools()
const { radios, typed, busy, updating, signal } = sik
const curves = ['local', 'remote', 'localNoise', 'remoteNoise'].map(id => t(`sik.signal.${id}`))

const why = computed(() => {
  const { reasonKey = 'sik.update.nothing', reasonParams = {} } = { ...updating.value }

  return t(reasonKey, reasonParams)
})

/** The two radios; one that was not read is null. */
const sides = computed(() => (['local', 'remote'] as SikEnd[]).map(end => ({ end, side: radios.value?.[end] ?? null })))
const names = computed(() => {
  const settings = sides.value.flatMap(({ side }) => side?.settings ?? [])

  return [...new Set(settings.map(s => s.name))]
})

/**
 * The settings of a radio.
 *
 * @param side the radio; null: not read yet
 * @returns their names
 */
const namesOf = (side: SikSide | null): readonly string[] => side?.settings.map(({ name }) => name) ?? SIK_SETTINGS

/**
 * What a setting is to be on the radios.
 *
 * @param name the setting
 * @returns the different values
 */
function valuesOf(name: string): Set<number> {
  return new Set(sides.value.flatMap(({ end, side }) => (side && settingOf(side, typed.value[end], name)) ?? []))
}

/**
 * A setting's number.
 *
 * @param side the radio
 * @param name the setting
 * @returns its number, or undefined when the radio has none of that name
 */
function idOf(side: SikSide, name: string): SikSetting['id'] | undefined {
  return side.settings.find(setting => setting.name === name)?.id
}

/**
 * What a setting can be.
 *
 * @param side the radio
 * @param end which of the two
 * @param name the setting
 * @returns its values; null for any number, and for one the radio has not
 */
function choicesOf(side: SikSide, end: SikEnd, name: string): { value: string, label: string }[] | null {
  const now = settingOf(side, typed.value[end], name)
  const setting = side.settings.find(one => one.name === name)

  return now === undefined || setting === undefined ? null : sikChoices(setting, now)
}

/**
 * The range of a setting.
 *
 * @param side the radio; null: not read yet
 * @param name the setting
 * @returns the least and the most it can be, or undefined when the radio doesn't say
 */
function rangeOf(side: SikSide | null, name: string): string | undefined {
  return side?.settings.find(setting => setting.name === name)?.range?.join('–')
}

onBeforeUnmount(() => {
  if (signal.value !== null) {
    void sik.unwatch()
  }
})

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
  max-width: 1200px;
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

.signal {
  flex: none;
  width: 100%;
  max-width: 900px;
  height: 260px;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  align-items: center;
}

.radios {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr));
  gap: var(--space-4);
}

fieldset {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-width: 0;
  padding: var(--space-2) var(--space-3);
  margin: 0;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-md);
}

legend {
  padding: 0 var(--space-1);
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

.settings {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: var(--space-2) var(--space-4);
}

.setting {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 6em;
  gap: var(--space-2);
  align-items: center;
  font-size: 0.75rem;
  overflow-wrap: anywhere;
}

.setting :deep(:is(.kit-input, .kit-select)) {
  width: 100%;
  min-height: 30px;
  padding-block: 0;
  font-size: var(--font-size-sm);
}

.key {
  overflow-wrap: anywhere;
}
</style>
