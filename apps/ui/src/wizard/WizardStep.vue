<template>
  <section class="step" :aria-label="step.title" data-testid="wizard-step">
    <header class="head">
      <h2 lang="en">{{ step.title }}</h2>
      <span class="need">{{ t('wizard.need', { percent: step.need }) }}</span>
      <div class="buttons">
        <CommandButton command="params.write" icon-position="left" />
        <CommandButton command="wizard.next" :args="{ step: step.id }" look="primary" icon-position="none" />
      </div>
    </header>
    <dl lang="en">
      <dt>{{ t('wizard.why') }}</dt><dd>{{ step.why }}</dd>
      <dt>{{ t('wizard.now') }}</dt><dd>{{ step.now }}</dd>
      <template v-if="step.before"><dt>{{ t('wizard.before') }}</dt><dd>{{ step.before }}</dd></template>
    </dl>
    <Banner v-if="step.note" tone="info"><span class="note" lang="en">{{ step.note }}</span></Banner>
    <div v-if="pages.length > 0" class="row">
      <span>{{ t('wizard.doHere') }}</span>
      <Button v-for="one in pages" :key="one" :data-go="one" @click="run('nav.page', { page: one })">
        {{ t(titleKey(one)) }}
      </Button>
    </div>
    <p v-if="step.scripts.length > 0" class="row">
      <span>{{ t('wizard.scripts') }}</span>
      <a v-for="{ name, url } in step.scripts" :key="name" :href="url" target="_blank" rel="noreferrer">{{ name }}</a>
    </p>
    <template v-if="ready">
      <PlaneServos v-if="step.assistant === 'planeServos'" />
      <WizardChanges v-if="step.changes.length > 0" :step="step" />
      <details v-if="page.items.length > 0" class="params" data-testid="wizard-params">
        <summary>{{ t('wizard.params', { count: page.items.length }) }}</summary>
        <ConfigPage :page="page" :title="step.title" />
      </details>
    </template>
    <p v-else class="row">
      <span>{{ t('wizard.download') }}</span>
      <CommandButton command="params.download" icon-position="left" />
    </p>
    <div class="row">
      <span>{{ t('wizard.read') }}</span>
      <a v-for="{ text, url } in step.links" :key="url" :href="url" target="_blank" rel="noreferrer" lang="en">{{ text }}</a>
    </div>
  </section>
</template>

<script setup lang="ts">
// One step of the wizard: why it is done, and then; the pages where it is done; the values proposed; its parameters; what there
// is to read about it.
import { Banner, Button } from '@flight-deck/design'
import { CommandButton, useCommandRunner } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import ConfigPage from '../config/ConfigPage.vue'
import type { PageDescriptor } from '../config/descriptor'
import { titleKey } from '../config/pages'
import type { Step } from './steps'
import PlaneServos from './PlaneServos.vue'
import WizardChanges from './WizardChanges.vue'

const props = defineProps<{
  /** The step. */
  step: Step
}>()

const { t } = useI18n()
const run = useCommandRunner()
const params = useParams()
const ready = computed(() => params.state.value.kind === 'ready')
const pages = computed(() => props.step.pages)

/** The step's parameters, as a page. */
const page = computed<PageDescriptor>(() => ({
  screen: 'Wizard', actions: [],
  items: props.step.params.filter(id => params.has(id)).map(id => ({ kind: 'param', id, control: id })),
}))
</script>

<style lang="postcss" scoped>
.step {
  display: grid;
  gap: var(--space-4);
}

.head,
.row,
.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-3);
  align-items: center;
}

.row {
  margin: 0;
}

.row > span {
  color: var(--color-text-muted);
}

.buttons {
  margin-left: auto;
}

h2 {
  margin: 0;
  font-size: var(--font-size-lg);
  font-weight: 600;
}

.need,
dt {
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

dl {
  display: grid;
  gap: var(--space-1);
  max-width: 85ch;
  margin: 0;
}

dd {
  margin: 0 0 var(--space-2);
}

.note {
  white-space: pre-line;
}

summary {
  cursor: pointer;
}

.row a {
  color: var(--color-accent);
}

/* The step has the button that writes. */
.params :deep(.config-page) {
  padding: var(--space-3) 0;
}

.params :deep(.config-page > .head) {
  display: none;
}
</style>
