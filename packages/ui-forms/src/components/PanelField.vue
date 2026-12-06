<template>
  <ParamField
    :name="label ?? id"
    :kind="kind ?? controlOf(meta)"
    :facts="facts"
    :rejection="rejection"
    :unit="unit ?? meta?.units"
    :min="min ?? meta?.min"
    :max="max ?? meta?.max"
    :step="step ?? meta?.increment"
    :integer="integer ?? isWholeType(type)"
    :options="options ?? enumOptions(meta?.values)"
    :bits="bits ?? bitOptions(meta?.bits, type ?? 'INT32')"
    :type="type"
    :input-id="inputId"
    :closed="closed"
    :compact="compact"
    :locked="locked"
    :data-param="id"
    @draft="emit('draft', $event)"
    @keep="emit('keep')"
    @take="emit('take')"
  />
</template>

<script setup lang="ts">
// A field bound to one parameter, from what the app gives it: the parameter's facts (the vehicle's value, the draft, the write
// and how it went), its metadata and its type. What the caller does not give (the control, the unit, the range, the step, the
// names of the values or the bits) comes from the metadata (@flight-deck/param-metadata); without metadata the field is a plain
// number. It is off when the caller says so (`disabled`: no vehicle, armed, a calibration runs) and for a parameter the vehicle
// sets itself (the metadata's ReadOnly). It holds nothing: it says what the person did (`draft`, `keep`, `take`) and the app
// keeps the draft and writes it. (Drone Configurator's PanelField read a panel and the metadata store; here they are props.)
import {
  type BitOption,
  type ControlKind,
  type EnumOption,
  type FieldFacts,
  type ParamMeta,
  bitOptions,
  controlOf,
  enumOptions,
  isWholeType,
} from '@flight-deck/param-metadata'
import { computed } from 'vue'
import ParamField from './ParamField.vue'

const props = withDefaults(defineProps<{
  /** The parameter's name. */
  id: string
  /** What the vehicle holds, the draft, what the vehicle held when it was begun, and where the write is. */
  facts: FieldFacts
  /** What is known of the parameter (none: a plain number). */
  meta?: ParamMeta | undefined
  /** The parameter's type on the vehicle (INT8, UINT16, REAL32 ...), if known. */
  type?: string | undefined
  /** Why the vehicle rejected the write (said with the `rejected` status). */
  rejection?: string | undefined
  /** Which control (else from the metadata: bits, a choice from names, or a number). */
  kind?: ControlKind | undefined
  /** What the field is called, for a screen reader and in a conflict's words (else the parameter's name). */
  label?: string | undefined
  /** The unit (else the metadata's). */
  unit?: string | undefined
  /** The lowest value, in the stored unit (else the metadata's). */
  min?: number | undefined
  /** The highest value (else the metadata's). */
  max?: number | undefined
  /** The step (else the metadata's increment). */
  step?: number | undefined
  /** Whole numbers only (else: the type is not a float). */
  integer?: boolean | undefined
  /** The names of the values (else the metadata's). */
  options?: EnumOption[] | undefined
  /** The names of the bits (else the metadata's). */
  bits?: BitOption[] | undefined
  /** The id of the control, for a `<label for>` on the page. */
  inputId?: string | undefined
  /** The field is off for a reason of the caller's (no vehicle, armed, a calibration runs). */
  disabled?: boolean
  /** A choice from the names only (a closed list: channels, say). */
  closed?: boolean
  /** For a table of fields: a status that takes room only when it says more than the vehicle's value. */
  compact?: boolean
}>(), {
  meta: undefined,
  type: undefined,
  rejection: undefined,
  kind: undefined,
  label: undefined,
  unit: undefined,
  min: undefined,
  max: undefined,
  step: undefined,
  integer: undefined,
  options: undefined,
  bits: undefined,
  inputId: undefined,
  disabled: false,
  closed: false,
  compact: false,
})

const emit = defineEmits<{
  /** The person made a draft: its value, in the stored unit. */
  draft: [value: number]
  /** The person keeps the draft over what the vehicle changed. */
  keep: []
  /** The person takes the vehicle's new value: the draft is dropped. */
  take: []
}>()

/** Off: the caller says so, or the vehicle sets the parameter itself. */
const locked = computed(() => props.disabled || props.meta?.readOnly === true)
</script>
