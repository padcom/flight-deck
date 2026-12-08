<template>
  <div class="field" :data-control="control">
    <label :for="uid" :title="hint">{{ label }}<code v-if="named" class="id">{{ row?.id }}</code></label>
    <CheckField
      v-if="row && check" :row="row" :values="check" :label="label" :input-id="uid"
      @draft="value => emit('change', value)" @keep="emit('keep')" @take="emit('take')"
    />
    <PanelField
      v-else-if="row" v-bind="field" :input-id="uid" compact
      @draft="value => emit('change', value)" @keep="emit('keep')" @take="emit('take')"
    />
    <TextInput v-else :id="uid" model-value="" disabled />
  </div>
</template>

<script setup lang="ts">
// A parameter as Mission Planner's pages have one: its label at the left of its field. One the vehicle does not have is empty and
// off, so that the others stay where they are.
import type { ParamMeta } from '@flight-deck/param-metadata'
import { TextInput } from '@flight-deck/design'
import { PanelField, type ParamRow } from '@flight-deck/ui-forms'
import { computed, useId } from 'vue'
import CheckField from './CheckField.vue'
import type { ParamItem } from './descriptor'

const props = defineProps<{
  /** The parameter; none: the vehicle does not have it. */
  row?: ParamRow | undefined
  /** Its label. */
  label: string
  /** The values of one that is a check box, ticked and not. */
  values?: ParamItem['values'] | undefined
  /** Whether the parameter's name is under the label. */
  named?: boolean
  /** The name of its control in Mission Planner. */
  control?: string | undefined
}>()

const emit = defineEmits<{
  /** It was changed: the value. */
  change: [value: number]
  /** The draft is kept over what the vehicle changed. */
  keep: []
  /** The vehicle's new value is taken. */
  take: []
}>()

const uid = useId()

/**
 * Whether a parameter can be more than two things.
 *
 * @param meta its metadata
 * @returns true when it can
 */
function isChoice(meta: ParamMeta = {}): boolean {
  return Object.keys(meta.values ?? {}).length > 2
}

/** The values a check box has. One that can be more than two things now is a choice: a tick would lose what it is. */
const check = computed(() => (isChoice(props.row?.meta) ? undefined : props.values))

const field = computed(() => {
  const { id, facts, meta, type, rejection, control } = props.row!

  return { id, label: props.label, facts, meta, type, kind: control, rejection, disabled: props.row!.disabled === true }
})

/**
 * What the metadata says of a parameter, at length.
 *
 * @param meta the metadata
 * @returns the words, '' for none
 */
const aboutOf = (meta: ParamMeta = {}): string => meta.longDescription ?? meta.description ?? ''

/** What it is, over its label: the parameter and what it does. */
const hint = computed(() => (props.row === undefined ? undefined : `${props.row.id}\n${aboutOf(props.row.meta)}`.trim()))
</script>

<style lang="postcss" scoped>
.field {
  --control-height: 30px;

  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
  gap: var(--space-2);
  align-items: start;
  font-size: var(--font-size-sm);
}

label {
  min-width: 0;
  padding-top: 5px;
  overflow-wrap: break-word;
  hyphens: auto;
}

.id {
  display: block;
  font-size: 0.6875rem;
  color: var(--color-text-muted);
}

/* A field's status is under its label and control, across the box; while it has nothing to add it takes no room. */
.field :deep(.param-field) {
  display: contents;
}

.field :deep(.field-status) {
  grid-column: 1 / -1;
}

.field :deep(.field-status:is([data-status='vehicle'], [data-status='unknown'])) {
  position: absolute;
}

.field :deep(.field-status .status span) {
  white-space: normal;
}

/* The controls fill their half of the line; a unit stays beside its number. */
.field :deep(.number-field) {
  display: flex;
  gap: var(--space-1);
}

.field :deep(.number-field .unit) {
  max-width: 3.5rem;
}

.field :deep(:is(.kit-input, .enum-input)) {
  flex: 1 1 0;
  width: 100%;
  min-width: 0;
  min-height: var(--control-height);
  padding-block: 0;
  padding-left: var(--space-2);
  font-size: var(--font-size-sm);
}

.field :deep(.enum-field) {
  width: 100%;
  min-width: 0;
}
</style>
