<template>
  <EnumField
    plain
    :style="{ '--select-width': `${width}ch` }"
    :model-value="chosen"
    :options="rows"
    :label="ariaLabel ?? ''"
    :input-id="id"
    :describedby="ariaDescribedby"
    :invalid="ariaInvalid === 'true'"
    :disabled="disabled"
    :tabindex="tabindex"
    @update:model-value="pick"
  />
</template>

<script setup lang="ts">
// A choice from words: the field of a parameter's named values (EnumField) without the numbers. The labels are the caller's
// (translated); what is said of the field (its id, its ARIA words) goes to the field in it, anything else to its root.
import { computed } from 'vue'
import EnumField from './EnumField.vue'

const model = defineModel<string>({ default: '' })

const props = defineProps<{
  /** What can be chosen. */
  options: { value: string, label: string }[]
  /** The field's id, for a `<label for>`. */
  id?: string | undefined
  /** What the field is, for a screen reader, when no label says it. */
  ariaLabel?: string | undefined
  /** The element that says more about it. */
  ariaDescribedby?: string | undefined
  /** `true` when what is chosen is not acceptable. */
  ariaInvalid?: 'true' | undefined
  /** It cannot be used now. */
  disabled?: boolean
  /** Its place in the order of the Tab key. */
  tabindex?: number | undefined
}>()

/** The widest the field makes itself, in characters (its longest label, when that is shorter). */
const MAX_WIDTH = 32

const rows = computed(() => props.options.map(({ label }, value) => ({ value, label })))
const chosen = computed(() => props.options.findIndex(option => option.value === model.value))
const width = computed(() => Math.min(MAX_WIDTH, Math.max(4, ...props.options.map(option => option.label.length))))

/**
 * Takes a row.
 *
 * @param row its place in the options
 */
function pick(row: number): void {
  model.value = props.options[row]?.value ?? model.value
}
</script>
