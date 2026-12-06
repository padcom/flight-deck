<template>
  <div class="config-view">
    <nav class="pages" :aria-label="t('setup.pagesLabel')" data-testid="setup-pages">
      <div class="list-state" data-testid="params-state" role="status">
        <span>{{ t(stateKey, stateParams) }}</span>
        <ProgressBar v-if="params.state.value.kind === 'downloading'" :value="progress" :label="t('setup.downloadingLabel')" />
        <CommandButton v-if="params.state.value.kind !== 'ready'" command="params.download" icon-position="left" />
      </div>
      <button
        v-for="page in pages"
        :key="page.screen"
        type="button"
        class="page"
        :data-page="page.screen"
        :aria-current="page.screen === shown?.screen ? 'page' : undefined"
        @click="chosen = page.screen"
      >
        {{ titleOf(page.screen) }}
      </button>
    </nav>
    <ConfigPage v-if="shown !== undefined" :page="shown" :title="titleOf(shown.screen)" />
    <EmptyState v-else class="empty" :title="t('setup.empty.title')" :help="t('setup.empty.help')" />
  </div>
</template>

<script setup lang="ts">
// Setup (Mission Planner's Config/Setup pages): the pages on the left, those of the specs that give the connected vehicle at
// least one parameter (all of them, whatever kind of vehicle: the specs do not say which page MP shows for which), with the
// state of the parameter list over them and the command that downloads it; the page chosen on the right (ConfigPage).
import type { ParamsState } from '@flight-deck/contract'
import { EmptyState, ProgressBar } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import ConfigPage from './ConfigPage.vue'
import { pagesFor } from './specs'

const { t, te } = useI18n()
const params = useParams()
const chosen = ref<string | null>(null)
const pages = computed(() => pagesFor(name => params.has(name)))
const shown = computed(() => pages.value.find(page => page.screen === chosen.value) ?? pages.value[0])

/** The words of each state of the list. */
const STATE_KEYS: Record<ParamsState['kind'], string> = {
  none: 'setup.state.none',
  downloading: 'setup.state.downloading',
  ready: 'setup.state.ready',
  failed: 'setup.state.failed',
}

const stateKey = computed(() => STATE_KEYS[params.state.value.kind])
const stateParams = computed(() => ({ ...params.state.value }))
const progress = computed(() => {
  const state = params.state.value

  return state.kind === 'downloading' && state.total > 0 ? state.received / state.total : 0
})

/**
 * A page's title: Mission Planner's name of it, else the screen's name.
 *
 * @param screen the screen
 * @returns the words
 */
function titleOf(screen: string): string {
  const key = `setup.pages.${screen}`

  return te(key) ? t(key) : screen
}
</script>

<style lang="postcss" scoped>
.config-view {
  display: grid;
  grid-template-columns: minmax(200px, 260px) minmax(0, 1fr);
  height: 100%;
  min-height: 0;
}

.pages {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  padding: var(--space-3);
  overflow: auto;
  background: var(--color-surface);
  border-right: 1px solid var(--color-border);
}

.list-state {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding-bottom: var(--space-3);
  margin-bottom: var(--space-2);
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
  border-bottom: 1px solid var(--color-border);
}

.page {
  padding: var(--space-2) var(--space-3);
  font: inherit;
  color: var(--color-text);
  text-align: left;
  cursor: pointer;
  background: none;
  border: 0;
  border-radius: var(--radius-sm);
}

.page:hover {
  background: var(--color-surface-raised);
}

.page[aria-current="page"] {
  font-weight: 600;
  color: var(--color-accent);
}

.empty {
  margin: var(--space-8);
}
</style>
