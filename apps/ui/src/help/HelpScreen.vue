<template>
  <section class="help" :aria-label="t('help.label')">
    <h2>{{ t('help.label') }}</h2>
    <p data-testid="backend-info">{{ t('app.backend', { version: info.version, platform: info.platform, arch: info.arch }) }}</p>
    <div class="actions">
      <CommandButton command="app.palette" icon-position="left" />
      <CommandButton command="app.shortcuts" icon-position="none" />
    </div>
    <h3>{{ t('updates.label') }}</h3>
    <p role="status" data-testid="updates">{{ updateText }}</p>
    <div class="actions">
      <CommandButton v-for="id in updateButtons" :key="id" :command="id" icon-position="none" />
    </div>
    <ul>
      <li v-for="[key, url] in LINKS" :key="key">
        <a :href="url" target="_blank" rel="noreferrer">{{ t(`help.link.${key}`) }}</a>
      </li>
    </ul>
    <h3>{{ t('help.changes') }}</h3>
    <section v-for="{ version, changes } in RELEASES" :key="version" :aria-label="version">
      <h4>{{ version }}</h4>
      <ul class="changes">
        <li v-for="change in changes" :key="change">{{ change }}</li>
      </ul>
    </section>
    <p class="muted">{{ t('help.licence') }}</p>
  </section>
</template>

<script setup lang="ts">
// Mission Planner's Help: what this is, and where more is said.
import { useAppInfo } from './appInfo'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import log from '../../../../CHANGELOG.md?raw'
import { useUpdates } from '../updates'
import { releasesOf } from './changes'

const info = useAppInfo()
const { state } = useUpdates()

const RELEASES = releasesOf(log)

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

const updateText = computed(() => {
  const now = state.value

  return t(`updates.state.${now.kind}`, now.kind === 'fetching' ? { ...now, percent: Math.round(now.percent) } : { ...now })
})

const updateButtons = computed(() => {
  const { kind } = state.value

  return kind === 'available' ? ['updates.fetch'] : [kind === 'ready' ? 'updates.install' : 'updates.check']
})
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
