<template>
  <div class="kit-segmented" role="radiogroup" :aria-label="label">
    <label v-for="option in options" :key="String(option.value)" class="segment" :data-value="option.value">
      <input
        :id="option.id"
        v-model="model"
        type="radio"
        :name="name"
        :value="option.value"
        :disabled="disabled || option.disabled"
      >
      <span>{{ option.label }}</span>
    </label>
  </div>
</template>

<script setup lang="ts" generic="T extends string | number">
import { useId } from 'vue'

// A choice of one among a few, drawn as joined segments. Under the drawing it is a group of native radio buttons, so
// the browser does the work: Tab goes into the group once, the arrow keys move and choose, and a screen reader says
// "1 of 3". The group needs a name (`label`). The values are text or numbers (a tab's index); an option can be off on its own
// (a battery the vehicle does not have).

/** One segment. */
export interface SegmentOption<V> {
  /** What choosing it sets. */
  value: V
  /** What it says. */
  label: string
  /** The id of its radio button, when a page needs one. */
  id?: string
  /** Whether it cannot be chosen. */
  disabled?: boolean
}

const model = defineModel<T>()
const name = useId()

defineProps<{
  /** What the choice is about (the name of the group for a screen reader). */
  label: string
  /** What can be chosen. */
  options: SegmentOption<T>[]
  /** Nothing can be chosen. */
  disabled?: boolean
}>()
</script>
