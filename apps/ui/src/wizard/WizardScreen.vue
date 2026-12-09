<template>
  <div class="wizard" data-view="wizard">
    <nav class="steps" :aria-label="t('wizard.title')">
      <header class="progress">
        <strong>{{ t('wizard.title') }}</strong>
        <span role="status" data-testid="wizard-progress">
          {{ t('wizard.progress', { done: doneCount, all: STEPS.length }) }}
        </span>
        <ProgressBar :value="doneCount / STEPS.length" :label="t('wizard.title')" />
      </header>
      <WizardLink :id="PARTS_PAGE" :current="shown === undefined">{{ t('wizard.parts') }}</WizardLink>
      <section v-for="phase in PHASES" :key="phase.name">
        <h3 lang="en">{{ phase.name }}</h3>
        <span v-if="phase.optional" class="optional">{{ t('wizard.optional') }}</span>
        <ul>
          <li v-for="step in phase.steps" :key="step.id">
            <WizardLink :id="step.id" :current="step.id === shown?.id" :done="done.includes(step.id)">
              <span lang="en">{{ step.title }}</span>
            </WizardLink>
          </li>
        </ul>
      </section>
      <CommandButton v-if="doneCount > 0" command="wizard.reset" icon-position="none" />
    </nav>
    <div :key="shown?.id ?? PARTS_PAGE" class="shown">
      <EmptyState v-if="!suits" :title="t('wizard.notFor.title')" :help="t('wizard.notFor.help')" />
      <WizardStep v-else-if="shown !== undefined" :step="shown" />
      <WizardParts v-else />
      <footer class="sources">
        <span>{{ t('wizard.source') }}</span>
        <a v-for="(url, name) in GUIDES" :key="name" :href="url" target="_blank" rel="noreferrer">{{ t(`wizard.${name}`) }}</a>
      </footer>
    </div>
  </div>
</template>

<script setup lang="ts">
// The wizard: a multicopter set up and tuned step by step, as ArduPilot's Methodic Configurator does it. Its steps at the left,
// the one chosen at the right, and links to what Methodic Configurator says.
import { EmptyState, ProgressBar } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useVehicle } from '../backend/vehicle'
import { useWizard } from './state'
import { GUIDES, PARTS_PAGE, PHASES, STEPS, isFor, stepById } from './steps'
import WizardLink from './WizardLink.vue'
import WizardParts from './WizardParts.vue'
import WizardStep from './WizardStep.vue'

const props = defineProps<{
  /** The step chosen last. */
  page: string | null
}>()

const { t } = useI18n()
const vehicle = useVehicle()
const { done } = useWizard()
const shown = computed(() => stepById(props.page))
const doneCount = computed(() => STEPS.filter(step => done.value.includes(step.id)).length)
const suits = computed(() => isFor(vehicle.state.value.heartbeat?.type ?? null))
</script>

<style lang="postcss" scoped>
.wizard {
  display: grid;
  grid-template-columns: minmax(220px, 300px) minmax(0, 1fr);
  height: 100%;
  min-height: 0;
}

.steps {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-3);
  overflow: auto;
  background: var(--color-surface);
  border-right: 1px solid var(--color-border);
}

.progress {
  display: grid;
  gap: var(--space-2);
}

h3 {
  margin: 0;
  font-size: var(--font-size-sm);
  font-weight: 600;
}

.optional {
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

ul {
  padding: 0;
  margin: var(--space-1) 0 0;
  list-style: none;
}

.shown {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  padding: var(--space-4) var(--space-6);
  overflow: auto;
}

.sources {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-4);
  padding-top: var(--space-3);
  margin-top: auto;
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
  border-top: 1px solid var(--color-border);
}

.sources a {
  color: var(--color-accent);
}
</style>
