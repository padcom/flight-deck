<template>
  <div class="config-view" :data-view="view">
    <SearchNav
      class="pages"
      :label="t('setup.pagesLabel', { screen: t(`cmd.nav.${view}`) })"
      :search-label="t('setup.search')"
      :empty-text="t('setup.noMatch')"
      :items="tree"
      :current="shown?.id ?? null"
      data-testid="setup-pages"
      @select="id => run('nav.page', { page: id })"
    >
      <div class="list-state" data-testid="params-state" role="status">
        <span>{{ stateText }}</span>
        <ProgressBar v-if="params.state.value.kind === 'downloading'" :value="progress" :label="t('setup.downloadingLabel')" />
        <CommandButton v-if="startable" command="params.download" icon-position="left" />
      </div>
    </SearchNav>
    <!-- (the one thing that scrolls; a page begins at its top) -->
    <div v-if="shown !== undefined" :key="shown.id" class="shown" :data-page="shown.id">
      <ArmingBanner v-if="followed !== null && shown.id !== FULL_LIST_PAGE" :reason="followed" />
      <a v-if="guide !== undefined" class="guide" :href="guide" target="_blank" rel="noreferrer" data-testid="guide">
        {{ t('setup.guide') }}
      </a>
      <component
        :is="screen.component"
        v-if="screen !== undefined && (ready || screen.always === true)"
        v-bind="screen.props"
        :title="titleOf(shown)"
      />
      <ConfigPage
        v-else-if="screen === undefined && described !== undefined"
        :page="described" :title="titleOf(shown)" :warn="/tuning/u.test(shown.id)"
      />
      <nav v-else-if="children.length > 0" class="children" :aria-label="titleOf(shown)">
        <h2>{{ titleOf(shown) }}</h2>
        <Button v-for="child in children" :key="child.id" :data-child="child.id" @click="run('nav.page', { page: child.id })">
          {{ titleOf(child) }}
        </Button>
      </nav>
      <EmptyState
        v-else
        class="empty"
        :title="t(emptyWords.title)"
        :help="t(emptyWords.help, { title: titleOf(shown), screen: shown.screen })"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
// Setup or Config (Mission Planner's Initial Setup and Config/Tuning): the tree of its pages on the left (specs/pages.json, the
// pages the connected vehicle is shown, under a search), with the state of the parameter list over them and the command that
// downloads it; the page chosen on the right. Choosing a page is the `nav.page` command. A page whose screen has parameter fields
// (its spec, specs/config) is a ConfigPage, one that MP builds in code has a screen of its own (screens.ts); any other says it
// is not here yet, naming MP's screen, so the tree is complete.
import { paramsStateWords } from './paramsState'
import { Button, EmptyState, ProgressBar, SearchNav } from '@flight-deck/design'
import { CommandButton, useCommandRunner } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import { useVehicle } from '../backend/vehicle'
import { usePreferences } from '../preferences'
import { useArming } from '../flight/arming'
import ArmingBanner from './ArmingBanner.vue'
import { FULL_LIST_PAGE } from './paramList'
import ConfigPage from './ConfigPage.vue'
import { type PageDescriptor, paramsOf } from './descriptor'
import { pageForm } from './forms'
import { isGroup } from './groups'
import { guideOf } from './guides'
import { type PageEntry, type View, navTree, shownPages, titleKey } from './pages'
import { screenOf } from './screens'
import { paramSpecOf } from './specs'

const props = defineProps<{
  /** Setup or Config. */
  view: View
  /** The page chosen last, in either tree. */
  page: string | null
}>()

const { t } = useI18n()
const run = useCommandRunner()
const { followed } = useArming()
const params = useParams()
const vehicle = useVehicle()
const { expertPages } = usePreferences().settings

/**
 * A page's title, as Mission Planner names it.
 *
 * @param page the page
 * @returns the words
 */
function titleOf(page: PageEntry): string {
  return t(titleKey(page.id))
}

const pages = computed(() => shownPages(props.view, {
  type: vehicle.state.value.heartbeat?.type ?? null, has: name => params.has(name),
}).filter(page => expertPages.value || page.advanced !== true))
const shown = computed(() => pages.value.find(page => page.id === props.page) ?? pages.value[0])
/** ArduPilot's guide to the page. */
const guide = computed(() => guideOf(shown.value?.id, vehicle.state.value.heartbeat?.type))
const tree = computed(() => navTree(pages.value, page => titleOf(page)))
const screen = computed(() => (shown.value === undefined ? undefined : screenOf(shown.value.id)))
const spec = computed(() => (shown.value === undefined ? undefined : paramSpecOf(shown.value.screen)))
const children = computed(() => pages.value.filter(page => page.parent === shown.value?.id))

/**
 * A page as a form: a group of parameters, or its spec's.
 *
 * @param page the page
 * @returns the form, or undefined for a page that is none
 */
function formOf(page: PageEntry): PageDescriptor | undefined {
  return pageForm(page.id, page.screen, params)
}

const described = computed(() => {
  const page = shown.value === undefined ? undefined : formOf(shown.value)

  return page !== undefined && paramsOf(page).length > 0 ? page : undefined
})

const ready = computed(() => params.state.value.kind === 'ready')

/** The page is here, when the vehicle has what it shows. */
const known = computed(() => {
  const here = spec.value !== undefined || screen.value !== undefined

  return here || isGroup(String(shown.value?.id))
})

/** What a page without a form says: not here yet, or (a parameter page) no parameters of this vehicle, or not downloaded. */
const emptyWords = computed(() => {
  if (params.state.value.kind === 'downloading') {
    return { title: 'setup.waiting.title', help: 'setup.waiting.help' }
  }
  if (!known.value) {
    return { title: 'setup.notHere.title', help: 'setup.notHere.help' }
  }

  return ready.value
    ? { title: 'setup.noParams.title', help: 'setup.noParams.help' }
    : { title: 'setup.empty.title', help: 'setup.empty.help' }
})

// The button starts a download: before the first, and again after one that failed (not while one runs, nor once done:
// the parameter list has its own button to download again).
const startable = computed(() => ['none', 'failed'].includes(params.state.value.kind))

const stateText = computed(() => {
  const { key, params: words } = paramsStateWords(params.state.value)
  const why = typeof words.why === 'string' ? { why: t(words.why) } : {}

  return t(key, { ...words, ...why })
})
const progress = computed(() => {
  const state = params.state.value

  return state.kind === 'downloading' && state.total > 0 ? state.received / state.total : 0
})

</script>

<style lang="postcss" scoped>
.config-view {
  display: grid;
  grid-template-columns: minmax(200px, 280px) minmax(0, 1fr);
  height: 100%;
  min-height: 0;
}

.children {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  align-content: flex-start;
  padding: var(--space-4) var(--space-6);
}

.children h2 {
  flex-basis: 100%;
  margin: 0;
  font-size: var(--font-size-lg);
  font-weight: 600;
}

.pages {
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
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
  border-bottom: 1px solid var(--color-border);
}

.shown {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: auto;
}

.guide {
  flex: none;
  align-self: flex-start;
  padding: var(--space-3) var(--space-6) 0;
  font-size: var(--font-size-sm);
  color: var(--color-accent);
}

.empty {
  margin: var(--space-8);
}
</style>
