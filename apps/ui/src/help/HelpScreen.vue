<template>
  <section class="help" :aria-label="t('help.label')">
    <h2>{{ t('help.label') }}</h2>
    <p data-testid="backend-info">{{ t('app.backend', { version: info.version, platform: info.platform, arch: info.arch }) }}</p>
    <div class="actions">
      <CommandButton command="app.palette" icon-position="left" />
      <CommandButton command="app.shortcuts" icon-position="none" />
    </div>
    <ul>
      <li v-for="[key, url] in LINKS" :key="key">
        <a :href="url" target="_blank" rel="noreferrer">{{ t(`help.link.${key}`) }}</a>
      </li>
    </ul>
    <p class="muted">{{ t('help.licence') }}</p>
  </section>
</template>

<script setup lang="ts">
// Mission Planner's Help: what this is, and where more is said.
import type { AppInfo } from '@flight-deck/contract'
import { CommandButton } from '@flight-deck/ui-commands'
import { useI18n } from 'vue-i18n'

defineProps<{
  /** The backend's own words about itself. */
  info: AppInfo
}>()

const LINKS = [
  ['copter', 'https://ardupilot.org/copter/'],
  ['plane', 'https://ardupilot.org/plane/'],
  ['rover', 'https://ardupilot.org/rover/'],
  ['sub', 'https://ardupilot.org/sub/'],
  ['planner', 'https://ardupilot.org/planner/'],
  ['forum', 'https://discuss.ardupilot.org/'],
  ['source', 'https://github.com/padcom/flight-deck'],
] as const

const { t } = useI18n()
</script>

<style lang="postcss" scoped>
.help {
  height: 100%;
  padding: var(--space-4) var(--space-6);
  overflow: auto;
}

.actions {
  display: flex;
  gap: var(--space-3);
}

li {
  padding: var(--space-2) 0;
}

a {
  color: var(--color-accent);
}

.muted {
  max-width: 60em;
  color: var(--color-text-muted);
}
</style>
