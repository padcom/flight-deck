<template>
  <section class="planner" :aria-label="title" data-screen="ConfigPlanner">
    <h2 class="title">{{ title }}</h2>
    <fieldset v-for="group in GROUPS" :key="group.id" class="group">
      <legend>{{ t(`planner.group.${group.id}`) }}</legend>
      <label v-for="one in group.settings" :key="one.name" class="setting">
        <span>{{ t(`planner.${one.name}`) }}</span>
        <Select
          :model-value="String(settings[one.name].value)" :options="optionsOf(one)" :data-setting="one.name"
          @update:model-value="value => set(one.name, String(value))"
        />
      </label>
      <Checkbox
        v-for="name in group.checks" :key="name" :model-value="settings[name].value" :data-setting="name"
        @update:model-value="on => set(name, String(on))"
      >{{ t(`planner.${name}`) }}</Checkbox>
      <p class="note">{{ t(`planner.note.${group.id}`) }}</p>
    </fieldset>
    <ShortcutList />
  </section>
</template>

<script setup lang="ts">
// Mission Planner's Planner page: Flight Deck's own settings, and its keyboard shortcuts.
import { Checkbox, Select } from '@flight-deck/design'
import { useCommandRunner } from '@flight-deck/ui-commands'
import { useI18n } from 'vue-i18n'
import { severityOf } from '../flight/model'
import { LENGTH_UNITS, type PreferenceName, SPEED_UNITS, usePreferences } from '../preferences'
import ShortcutList from './ShortcutList.vue'

defineProps<{
  /** Its title. */
  title: string
}>()

/** A setting that is chosen from a few values. */
interface Choice {
  /** Its name. */
  name: Exclude<PreferenceName, 'loadParams' | 'loadMission'>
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
  checks: ('loadParams' | 'loadMission')[]
}

const GROUPS: readonly Group[] = [
  { id: 'units', checks: [], settings: [{ name: 'length', values: LENGTH_UNITS }, { name: 'speed', values: SPEED_UNITS }] },
  {
    id: 'telemetry', checks: [],
    settings: [{ name: 'allHz', values: [1, 2, 3, 4, 5, 8, 10, 20, 50] },
      { name: 'attitudeHz', values: [0, 2, 5, 10, 20, 50, 100] }],
  },
  { id: 'connecting', checks: ['loadParams', 'loadMission'], settings: [] },
  { id: 'messages', checks: [], settings: [{ name: 'severity', values: [7, 6, 5, 4, 3, 2] }] },
]
const { t } = useI18n()
const run = useCommandRunner()
const { settings } = usePreferences()

/** What each value of a setting is called, when it is not itself. */
const WORDS: Partial<Record<PreferenceName, (value: number) => string>> = {
  allHz: value => t('planner.hz', { value }),
  attitudeHz: value => (value === 0 ? t('planner.asAll') : t('planner.hz', { value })),
  severity: value => t(value === 7 ? 'planner.allMessages' : 'planner.andWorse', { name: t(severityOf(value).key) }),
}

/**
 * The values of a setting to choose from.
 *
 * @param choice the setting
 * @returns the options
 */
function optionsOf(choice: Choice): { value: string, label: string }[] {
  const words = WORDS[choice.name] ?? String

  return choice.values.map(value => ({ value: String(value), label: words(value as number) }))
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
</style>
