<template>
  <section class="planner" :aria-label="title" data-screen="ConfigPlanner">
    <h2 class="title">{{ title }}</h2>
    <fieldset v-for="group in GROUPS" :key="group.id" class="group">
      <legend>{{ t(`planner.group.${group.id}`) }}</legend>
      <label v-for="one in group.settings" :key="one.name" class="setting">
        <span>{{ t(`planner.${one.name}`) }}</span>
        <Select
          :model-value="shown(one.name)" :options="optionsOf(one)" :data-setting="one.name"
          @update:model-value="value => set(one.name, String(value))"
        />
      </label>
      <Checkbox
        v-for="name in group.checks" :key="name" :model-value="settings[name].value" :data-setting="name"
        @update:model-value="on => set(name, String(on))"
      >{{ t(`planner.${name}`) }}</Checkbox>
      <label v-for="name in group.texts ?? []" :key="name" class="setting">
        <span>{{ t(`planner.${name}`) }}</span>
        <input
          class="text" :value="settings[name].value" spellcheck="false" :data-setting="name"
          @change="event => set(name, (event.target as HTMLInputElement).value)"
        >
      </label>
      <div v-if="group.commands" class="setting">
        <CommandButton v-for="command in group.commands" :key="command" :command="command" />
      </div>
      <p class="note">{{ t(`planner.note.${group.id}`) }}</p>
    </fieldset>
    <fieldset class="group">
      <legend>{{ t('planner.group.password') }}</legend>
      <label class="setting">
        <span>{{ t('planner.password') }}</span>
        <input v-model="password" class="text" type="password" autocomplete="new-password" data-setting="password">
      </label>
      <div class="setting">
        <CommandButton command="password.set" :args="{ password }" />
      </div>
      <p class="note">{{ t('planner.note.password') }}</p>
    </fieldset>
  </section>
</template>

<script setup lang="ts">
// Mission Planner's Planner page: Flight Deck's own settings. The keyboard shortcuts have a page of their own.
import { Checkbox, Select } from '@flight-deck/design'
import { COORDINATE_FORMATS } from '@flight-deck/mission'
import { CommandButton, useCommandRunner } from '@flight-deck/ui-commands'
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { severityOf } from '../flight/model'
import { PROVIDER_IDS, type ProviderKey } from '../map/providers'
import { LANGUAGES as NAMES } from '../i18n/languages'
import { VOICE_LANGUAGES } from '../voice/languages'
import { HEIGHT_UNITS, LANGUAGES, LENGTH_UNITS, type PreferenceName, SPEED_UNITS, usePreferences } from '../preferences'

defineProps<{
  /** Its title. */
  title: string
}>()

/** A setting that is yes or no. */
type Check
  = 'reach' | 'legend' | 'vario' | 'expertPages' | 'kIndex' | 'mapGrid' | 'airports' | 'hudFixed' | 'fastMission'
    | 'loadParams' | 'loadMission' | 'mapOffline' | 'trafficSend' | 'autoConnect' | 'readOnly'
    | 'rawLog' | 'kmlServer' | 'dtr' | 'rts' | 'checkFirmware'
    | 'voice' | 'voiceArmedOnly' | 'voiceModes' | 'voiceWaypoints' | 'voiceArming' | 'voiceLink'
    | 'voiceMessages' | 'voiceWarnings'

/** A setting that is a text. */
type Text = ProviderKey | 'trafficAddress' | 'logFolder' | 'elevationFolder'

/** A setting that is chosen from a few values. */
interface Choice {
  /** Its name. */
  name: Exclude<PreferenceName, Check | Text>
  /** The values. */
  values: readonly (string | number)[]
}

/** A group of settings. */
interface Group {
  /** Its name. */
  id: string
  /** Those chosen from a few values. */
  settings: Choice[]
  /** Those that are yes or no. */
  checks: Check[]
  /** Those that are texts. */
  texts?: Text[]
  /** The commands beside them. */
  commands?: string[]
}

const GROUPS: readonly Group[] = [
  {
    id: 'language', checks: [],
    settings: [{ name: 'language', values: LANGUAGES }, { name: 'voiceLanguage', values: VOICE_LANGUAGES }],
  },
  {
    id: 'units', checks: [], settings: [{ name: 'length', values: LENGTH_UNITS },
      { name: 'height', values: HEIGHT_UNITS },
      { name: 'speed', values: SPEED_UNITS },
      { name: 'coordinates', values: COORDINATE_FORMATS }],
  },
  {
    id: 'hud', checks: ['hudFixed', 'vario', 'expertPages'],
    settings: [
      { name: 'batteryCells', values: Array.from({ length: 15 }, (_, i) => i) },
      { name: 'reserve', values: [0, 10, 15, 20, 25, 30, 40, 50] },
    ],
  },
  {
    id: 'telemetry', checks: [],
    settings: [{ name: 'allHz', values: [1, 2, 3, 4, 5, 8, 10, 20, 50] },
      { name: 'attitudeHz', values: [0, 2, 5, 10, 20, 50, 100] },
      ...(['positionHz', 'statusHz', 'rcHz', 'sensorsHz'] as const).map(name => ({ name, values: [0, 1, 2, 3, 5, 10, 20] }))],
  },
  {
    id: 'connecting', checks: ['autoConnect',
      'loadParams',
      'loadMission',
      'checkFirmware',
      'readOnly',
      'dtr',
      'rts',
      'rawLog',
      'kmlServer'],
    settings: [{ name: 'waitSeconds', values: [5, 10, 30, 60, 120] }], texts: ['logFolder'],
  },
  {
    id: 'map', checks: ['mapOffline', 'mapGrid', 'airports', 'reach', 'legend', 'kIndex', 'fastMission'], settings: [
      { name: 'mapSource', values: PROVIDER_IDS },
      { name: 'trackLength', values: [0, 100, 200, 500, 1000, 2000] },
      { name: 'rangeCircle', values: [0, 250, 500, 1000, 2000, 5000, 10_000, 20_000] },
    ],
    texts: ['mapboxKey', 'maptilerKey', 'thunderforestKey', 'mapUrl', 'elevationFolder'],
    commands: ['map.service.ask', 'map.layer.ask', 'map.empty', 'layer.web.ask', 'terrain.card', 'terrain.make.ask'],
  },
  { id: 'traffic', checks: ['trafficSend'], settings: [], texts: ['trafficAddress'] },
  {
    id: 'voice',
    checks: ['voice',
      'voiceArmedOnly',
      'voiceModes',
      'voiceWaypoints',
      'voiceArming',
      'voiceLink',
      'voiceMessages',
      'voiceWarnings'],
    settings: [
      { name: 'voiceVolume', values: [100, 75, 50, 25] },
      { name: 'voiceBattery', values: [0, 10, 15, 20, 25, 30, 40, 50] },
      { name: 'voiceAltitude', values: [0, 2, 5, 10, 20, 30, 50] },
      { name: 'voiceGroundspeed', values: [0, 2, 5, 8, 10, 12, 15, 20] },
      { name: 'voiceAirspeed', values: [0, 5, 8, 10, 12, 15, 20] },
      { name: 'voiceStatus', values: [0, 10, 30, 60, 120, 300] },
    ],
  },
  { id: 'messages', checks: [], settings: [{ name: 'severity', values: [7, 6, 5, 4, 3, 2] }] },
]
const { t } = useI18n()
const run = useCommandRunner()
const { settings, spoken } = usePreferences()
const password = ref('')

const orNever = (words: (value: number) => string) => (value: number): string => (
  value === 0 ? t('planner.voiceNever') : words(value))
const rate = (value: number): string => (value === 0 ? t('planner.asAll') : t('planner.hz', { value }))

/** What each value of a setting is called, when it is not itself. */
const WORDS: Partial<Record<PreferenceName, (value: never) => string>> = {
  language: (code: string) => NAMES[code] ?? t('planner.systemLanguage'),
  voiceLanguage: (code: string) => ({ ...NAMES, 'en': 'English (US)', 'en-GB': 'English (UK)' })[code]!,
  mapSource: (id: string) => t(`planner.map.${id}`),
  height: (unit: string) => (unit === 'same' ? t('planner.sameUnit') : unit),
  coordinates: (id: string) => t(`planner.coordinatesAs.${id}`),
  allHz: (value: number) => t('planner.hz', { value }),
  ...Object.fromEntries((['attitudeHz', 'positionHz', 'statusHz', 'rcHz', 'sensorsHz'] as const).map(name => [name, rate])),
  trackLength: (value: number) => t(value === 0 ? 'planner.wholeTrack' : 'planner.places', { value }),
  rangeCircle: (value: number) => (value === 0 ? t('planner.noCircle') : `${value} m`),
  reserve: (value: number) => `${value} %`,
  batteryCells: (value: number) => (value === 0 ? t('planner.noCells') : String(value)),
  voiceVolume: (value: number) => `${value} %`,
  voiceBattery: orNever(value => `${value} %`),
  voiceAltitude: orNever(value => `${value} m`),
  voiceGroundspeed: orNever(value => `${value} m/s`),
  voiceAirspeed: orNever(value => `${value} m/s`),
  voiceStatus: orNever(value => t('planner.seconds', { value })),
  waitSeconds: (value: number) => t('planner.seconds', { value }),
  severity: (value: number) => t(value === 7 ? 'planner.allMessages' : 'planner.andWorse', { name: t(severityOf(value).key) }),
}

/**
 * The values of a setting to choose from.
 *
 * @param choice the setting
 * @returns the options
 */
function optionsOf(choice: Choice): { value: string, label: string }[] {
  const words = WORDS[choice.name] ?? String

  return choice.values.map(value => ({ value: String(value), label: words(value as never) }))
}

/**
 * What is shown of a setting.
 *
 * @param name the setting
 * @returns its value; of the spoken language the one that is spoken
 */
function shown(name: PreferenceName): string {
  return name === 'voiceLanguage' ? spoken.value : String(settings[name].value)
}

/**
 * Changes a setting.
 *
 * @param name the setting
 * @param value its value
 */
function set(name: PreferenceName, value: string): void {
  void run('settings.set', { name, value })
}
</script>

<style lang="postcss" scoped>
.planner {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  padding: var(--space-4) var(--space-6);
}

.title {
  margin: 0;
  font-size: var(--font-size-lg);
  font-weight: 600;
}

.group {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3) var(--space-4);
  align-items: end;
  max-width: 720px;
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--color-border);
}

.setting {
  display: grid;
  gap: var(--space-1);
}

.note {
  flex-basis: 100%;
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}
.text {
  min-width: 20rem;
  padding: var(--space-1) var(--space-2);
  color: inherit;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm, 4px);
}
</style>
