<template>
  <section class="config-page" :aria-label="title" :data-screen="page.screen">
    <header class="head">
      <h2 class="title">{{ title }}</h2>
      <div class="buttons">
        <CommandButton v-if="names.length > 0" command="params.refresh" :args="{ names: names.join(',') }" icon-position="none" />
        <CommandButton command="params.write" look="primary" icon-position="left" />
      </div>
    </header>
    <Banner v-if="doubled.length > 0" tone="warn" data-testid="doubled">
      {{ t('setup.doubled', { names: doubled.join(', ') }) }}
    </Banner>
    <p v-show="!described" class="metadata" data-testid="metadata-state" role="status">{{ metadataWords }}</p>
    <slot />
    <!-- A page may draw its form itself. -->
    <slot name="form" :rows="rows" :change="change" :settle="params.settle">
      <CompactForm
        :rows="rows"
        @change="change"
        @keep="id => params.settle(id, 'keep')"
        @take="id => params.settle(id, 'take')"
      />
    </slot>
    <div v-if="missing.length > 0" class="actions" data-testid="page-actions">
      <span>{{ t('setup.actionsLabel') }}</span>
      <ul class="action-list">
        <li v-for="action in missing" :key="action.id" :data-action="action.id">{{ t(action.label.key) }}</li>
      </ul>
    </div>
  </section>
</template>

<script setup lang="ts">
// One Setup page: its parameters as a CompactForm (config/rows.ts), each field showing the vehicle's value, the draft, the write
// and how it went; a change is a draft, and the Write command writes every draft (each read back from the vehicle). Over the
// form, what the parameters' descriptions are (without them the fields are plain numbers, with the page's ranges); under it,
// the page's buttons in Mission Planner, which are not here yet.
import { Banner } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { type MetadataState, type Rejection, useParams } from '../backend/params'
import { useVehicle } from '../backend/vehicle'
import { type PageDescriptor, paramsOf } from './descriptor'
import { isDoubled } from './tuning'
import { formRows } from './rows'
import CompactForm from './CompactForm.vue'

const props = defineProps<{
  /** The page. */
  page: PageDescriptor
  /** Its title. */
  title: string
  /** Whether values that are more than doubled are pointed out (tuning). */
  warn?: boolean
}>()

const emit = defineEmits<{
  /** A parameter was changed by its field. */
  changed: [name: string, value: number]
}>()

const { t } = useI18n()
const params = useParams()
const vehicle = useVehicle()

/**
 * Changes a parameter.
 *
 * @param name the parameter
 * @param value its value
 */
function change(name: string, value: number): void {
  params.draft(name, value)
  emit('changed', name, value)
}

/**
 * Why a write was rejected, in words.
 *
 * @param rejection the reason
 * @returns the words, or undefined
 */
function rejected(rejection: Rejection | undefined): string | undefined {
  return rejection === undefined ? undefined : t(rejection.key, rejection.params)
}

/**
 * Why there are no descriptions, in words, and what the fields are without them.
 *
 * @param reasonKey why not
 * @param problem what is wrong with the file, if that is why
 * @returns the words
 */
function missingText(reasonKey: string, problem: string | undefined): string {
  const said = problem === undefined ? '' : t(`forms.metadata.${problem}`)

  return `${t(reasonKey, { problem: said })} ${t('setup.metadata.without')}`
}

/**
 * What the descriptions are, in words.
 *
 * @param state the descriptions' state
 * @returns the words
 */
function metadataText(state: MetadataState): string {
  if (state.kind === 'ready') {
    return state.version === null ? t('setup.metadata.latest') : t('setup.metadata.version', { version: state.version })
  }

  return state.kind === 'missing' ? missingText(state.reasonKey, state.problem) : t(`setup.metadata.${state.kind}`)
}

/** Mission Planner's buttons that are not here (writing and reading the parameters is, by other buttons). */
const missing = computed(() => props.page.actions.filter(({ id }) => !/^but_(?:write|refresh|rerequest)/iu.test(id)))

const names = computed(() => paramsOf(props.page).map(({ id }) => id))
const doubled = computed(() => (props.warn ? names.value.filter(name => isDoubled(params.facts(name))) : []))
const described = computed(() => params.metadata.value.kind === 'ready')
const metadataWords = computed(() => metadataText(params.metadata.value))

const rows = computed(() => formRows(props.page, {
  facts: name => params.facts(name),
  meta: name => params.meta(name),
  typeOf: name => params.typeOf(name),
  rejection: name => rejected(params.rejection(name)),
  say: key => t(key),
  disabled: vehicle.link.value.kind !== 'connected',
}))
</script>

<style lang="postcss" scoped>
.config-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-height: 0;
  padding: var(--space-4) var(--space-6);
  overflow: auto;
}

.head {
  display: flex;
  gap: var(--space-4);
  align-items: center;
  justify-content: space-between;
}

.buttons {
  display: flex;
  gap: var(--space-2);
}

.title {
  margin: 0;
  font-size: var(--font-size-lg);
  font-weight: 600;
}

.action-list {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-3);
  padding: 0;
  margin: var(--space-1) 0 0;
  list-style: none;
}

.metadata,
.actions {
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}
</style>
