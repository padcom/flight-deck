<template>
  <TextInput
    :model-value="shown"
    mono
    inputmode="decimal"
    autocomplete="off"
    :invalid="invalid || (text === undefined && own.trim() !== '' && parsed === undefined)"
    @update:model-value="typed"
  />
</template>

<script setup lang="ts">
// The field every number is typed in. It shows the number rounded (0.1 for the vehicle's 0.10000000149: @flight-deck/numbers),
// and the number itself is not changed until something is typed. What is typed is kept as text, and the number it says (null
// for an empty one, or one that is no number) is told as it is typed. When the number changes under the field, the text follows.
//
// A caller with its own idea of what a text means (a unit, limits, Enter to settle) holds the text: `v-model:text`, null while
// nothing is typed.
import { numberText } from '@flight-deck/numbers'
import { computed, ref, toValue, watch } from 'vue'
import TextInput from './TextInput.vue'

const props = defineProps<{
  /** The number, or null for none. */
  modelValue: number | null
  /** The decimals it is rounded to (else to the digits that mean something). */
  decimals?: number | undefined
  /** What is being typed, when the caller holds it: null while nothing is. */
  text?: string | null | undefined
  /** The number is not acceptable. */
  invalid?: boolean | undefined
}>()
const emit = defineEmits<{
  /** Another number was typed, or null for none. */
  'update:modelValue': [value: number | null]
  /** Something was typed. */
  'update:text': [text: string]
}>()

/**
 * The number a text says: null for an empty one, undefined for one that is no number.
 *
 * @param text what was typed
 * @returns the number, null or undefined
 */
function numberOf(text: string): number | null | undefined {
  const clean = text.trim().replace(',', '.')
  if (clean === '') {
    return null
  }
  const value = Number(clean)

  return Number.isFinite(value) ? value : undefined
}

/**
 * The text that says a number.
 *
 * @param value the number, or null
 * @returns the text
 */
function textOf(value: number | null): string {
  return value === null ? '' : numberText(value, props.decimals)
}

const own = ref(textOf(toValue(() => props.modelValue)))
const parsed = ref<number | null | undefined>(toValue(() => props.modelValue))
const shown = computed(() => (props.text === undefined ? own.value : props.text ?? textOf(props.modelValue)))

// The number changed (an Undo, another item selected): the text says it, unless it already does. A text that is no number was
// told as null, so it is the text that stays then.
watch(() => props.modelValue, value => {
  if ((parsed.value ?? null) !== value) {
    own.value = textOf(value)
    parsed.value = value
  }
})

/**
 * What was typed: kept, and told. A text that is no number is told as nothing, so that the caller never keeps the number that
 * was there before while the field shows something else.
 *
 * @param value the text
 */
function typed(value: string): void {
  own.value = value
  parsed.value = numberOf(value)
  emit('update:text', value)

  if ((parsed.value ?? null) !== props.modelValue) {
    emit('update:modelValue', parsed.value ?? null)
  }
}
</script>
