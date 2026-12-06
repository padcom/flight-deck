<template>
  <Pane class="param-pane" contain>
    <template #top>
      <div class="param-detail">
        <p v-if="!param" class="muted">{{ t('forms.editor.select') }}</p>
        <!-- The panel's heading: the name of the parameter and, when the metadata has one, what it is in a few words. The long
             text and the facts are in the Description below. -->
        <header v-else>
          <h2 class="param-name">{{ param.name }}</h2>
          <p v-if="meta?.description" class="description">{{ meta.description }}</p>
        </header>
      </div>
      <!-- Escape in the field goes back to the list (a field of names with its list open closes that first, and keeps the
           key). -->
      <div v-if="param" class="param-edit" @keydown.esc="backToList">
        <!-- The parameter's field: a number, a choice from names or the bits of a bitmask, by its metadata, with a line that
             says whether it shows the vehicle's value, a draft, a write, or a conflict. -->
        <PanelField
          :id="param.name"
          :facts="shownFacts"
          :meta="meta"
          :type="param.type"
          :label="t('forms.editor.newValue')"
          :input-id="inputId"
          :rejection="rejection"
          :disabled="disabled"
          @draft="emit('draft', param.name, $event)"
          @keep="emit('keep', param.name)"
          @take="emit('take', param.name)"
        />
        <!-- Only for a parameter that is not at its initial value (the one it had at the last complete download): makes a draft
             of that value, and nothing is written until Write is pressed. -->
        <Button
          v-if="initialValue !== undefined"
          class="reset-one"
          :disabled="disabled"
          :title="t('forms.params.initial.resetHelp', { initial: showNumber(initialValue) })"
          @click="emit('draft', param.name, initialValue)"
        >
          {{ t('forms.params.initial.reset') }}
        </Button>
      </div>
    </template>
    <ParamDescription
      :id="param?.name ?? null"
      :params="params"
      :metadata="metadata"
      :group-by="groupBy"
      @select="emit('select', $event)"
    />
    <template v-if="$slots.default" #bottom>
      <!-- The changes to write (StagedChanges), pinned at the bottom. -->
      <slot />
    </template>
  </Pane>
</template>

<script setup lang="ts">
// The detail of the selected parameter, from Drone Configurator (MIT): its name and what it is, the field for its value (this
// package's PanelField, bound to the parameter's facts: the vehicle's value, the draft, the write), the way back to its initial
// value, then the description (with the related parameters of its group), and at the bottom what the caller puts there (the
// changes to write). It holds nothing: what the person does is said (`draft`, `keep`, `take`, `select`, `back`), and the caller
// keeps the draft and writes it. (Drone Configurator's editor typed a draft as text and queued it; here the field is a
// PanelField.)
import { Button, Pane } from '@flight-deck/design'
import {
  type FieldFacts,
  type GroupBy,
  type Initial,
  type Metadata,
  type ParamEntry,
  canonical,
  changedIds,
  initialIfChanged,
  listParams,
  showNumber,
} from '@flight-deck/param-metadata'
import { computed, nextTick, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import PanelField from '../PanelField.vue'
import ParamDescription from './ParamDescription.vue'

const props = withDefaults(defineProps<{
  /** The selected parameter (null: none). */
  param: ParamEntry | null
  /** Its facts (else: the vehicle's value, no draft). */
  facts?: FieldFacts | undefined
  /** The vehicle's parameters, for the related ones. */
  params?: readonly ParamEntry[]
  /** What the metadata says of the parameters (empty: none loaded). */
  metadata?: Metadata
  /** How the groups are made (the related parameters are of the same group). */
  groupBy?: GroupBy
  /** The values at the last complete download (null: none). */
  initial?: Initial | null
  /** Why the vehicle rejected the last write. */
  rejection?: string | undefined
  /** The field is off for the caller's reasons (no vehicle, a write under way). */
  disabled?: boolean
}>(), {
  facts: undefined,
  params: () => [],
  metadata: () => new Map(),
  groupBy: 'name',
  initial: null,
  rejection: undefined,
  disabled: false,
})

const emit = defineEmits<{
  /** A draft of the parameter: its value, in the stored unit (the reset to the initial value too). */
  draft: [id: string, value: number]
  /** The person keeps the draft over what the vehicle changed. */
  keep: [id: string]
  /** The person takes the vehicle's new value: the draft is dropped. */
  take: [id: string]
  /** A related parameter was pressed: the caller selects it. */
  select: [id: string]
  /** Escape in the field: the caller gives the list the focus. */
  back: []
}>()

const { t } = useI18n()
const inputId = `${useId()}-value`
const meta = computed(() => (props.param ? props.metadata.get(props.param.name) : undefined))
const shownFacts = computed<FieldFacts>(() => props.facts
  ?? { vehicle: props.param?.value, draft: null, basis: undefined, write: 'idle' })
// The initial value of the parameter, when it is not at it (else undefined: there is nothing to reset).
const listed = computed(() => listParams(props.param ? [props.param] : []))
const initialValue = computed(() => {
  const [one] = listed.value
  const was = initialIfChanged(one?.id, changedIds(listed.value, props.initial), props.initial)

  return one && was !== undefined ? canonical(one, was) : undefined
})

/**
 * Escape in the field: back to the list, unless something else took the key (the field's list of names, which it closed).
 *
 * @param event the key press
 */
function backToList(event: KeyboardEvent): void {
  if (!event.defaultPrevented) {
    emit('back')
  }
}

/** Puts the focus in the value field, with its text selected (Enter in the list, a command of the app's). */
async function focus(): Promise<void> {
  await nextTick()
  const field = document.getElementById(inputId) as HTMLInputElement | null
  field?.focus()
  field?.select?.()
}

defineExpose({
  /** Puts the focus in the value field, with its text selected. */
  focus,
})
</script>
