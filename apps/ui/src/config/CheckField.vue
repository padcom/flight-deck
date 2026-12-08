<template>
  <div class="param-field check-field" :data-param="row.id" :data-status="statusOf(row.facts)">
    <div class="check">
      <Checkbox
        :id="inputId" :model-value="shownValue(row.facts) === values.on" :disabled="row.disabled === true"
        :aria-label="label"
        :aria-describedby="`${inputId}-status`" @update:model-value="on => emit('draft', on ? values.on : values.off)"
      />
    </div>
    <FieldStatusLine
      :name="label" :facts="row.facts" :show="String" :rejection="row.rejection" :status-id="`${inputId}-status`" compact
      @keep="emit('keep')" @take="emit('take')"
    />
  </div>
</template>

<script setup lang="ts">
// A parameter that is one of two values, as the check box Mission Planner has for it, and what its field says of it.
// Its label is beside it.
import { Checkbox } from '@flight-deck/design'
import { shownValue, statusOf } from '@flight-deck/param-metadata'
import { FieldStatusLine, type ParamRow } from '@flight-deck/ui-forms'
import type { ParamItem } from './descriptor'

defineProps<{
  /** The parameter. */
  row: ParamRow
  /** Its values, ticked and not. */
  values: NonNullable<ParamItem['values']>
  /** Its words. */
  label: string
  /** The id of the check box. */
  inputId: string
}>()

const emit = defineEmits<{
  /** It was ticked or not: the value. */
  draft: [value: number]
  /** The draft is kept over what the vehicle changed. */
  keep: []
  /** The vehicle's new value is taken. */
  take: []
}>()
</script>

<style lang="postcss" scoped>
.check {
  display: flex;
  align-items: center;
  min-height: var(--control-height);
}
</style>
