<template>
  <div class="compact-form">
    <component
      :is="box.heading === '' ? 'div' : 'fieldset'" v-for="box in boxes" :key="box.rows[0]!.id" class="box"
      :class="{ small: box.rows.length < 3 }"
    >
      <legend v-if="box.heading !== ''">{{ box.heading }}</legend>
      <FieldLine
        v-for="row in box.rows" :key="row.id" :row="row" :label="labelOf(row)" :named="row.label === undefined"
        @change="value => emit('change', row.id, value)" @keep="emit('keep', row.id)" @take="emit('take', row.id)"
      />
    </component>
  </div>
</template>

<script setup lang="ts">
// The parameters of a page in little room: each label at the left of its field, the fields side by side where there is room, in
// boxes under their headings.
import type { FormRow, ParamRow } from '@flight-deck/ui-forms'
import { computed } from 'vue'
import FieldLine from './FieldLine.vue'
import { boxesOf } from './compactForm'

const props = defineProps<{
  /** The rows: parameters, and headings. */
  rows: readonly FormRow[]
}>()

const emit = defineEmits<{
  /** A field was changed: its parameter and the value. */
  change: [id: string, value: number]
  /** The draft is kept over what the vehicle changed. */
  keep: [id: string]
  /** The vehicle's new value is taken. */
  take: [id: string]
}>()

const boxes = computed(() => boxesOf(props.rows))

/**
 * A parameter's label.
 *
 * @param row the parameter
 * @returns what the page calls it, else what ArduPilot does
 */
const labelOf = (row: ParamRow): string => row.label ?? row.meta?.description ?? row.id
</script>

<style lang="postcss" scoped>
.compact-form {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 420px), 1fr));
  gap: var(--space-3);
  max-width: 1200px;
}

.box:not(.small) {
  grid-column: 1 / -1;
}

.box {
  box-sizing: border-box;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr));
  gap: var(--space-2) var(--space-5);
  min-width: 0;
  padding: var(--space-2) var(--space-3);
  margin: 0;
  border: 1px solid transparent;
}

div.box {
  padding-inline: 0;
}

fieldset.box {
  border-color: var(--color-border-strong);
  border-radius: var(--radius-md);
}

legend {
  padding: 0 var(--space-1);
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}
</style>
