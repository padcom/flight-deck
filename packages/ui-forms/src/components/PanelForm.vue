<template>
  <div class="panel-form">
    <template v-for="row in rows" :key="row.id">
      <SectionLabel v-if="row.kind === 'head'" :level="3">{{ row.text }}</SectionLabel>
      <p v-else-if="row.kind === 'note'" class="form-note">{{ row.text }}</p>
      <p v-else-if="row.kind === 'warn'" class="form-warn" role="alert">{{ row.text }}</p>
      <div v-else-if="row.kind === 'info'" class="form-info">
        <span>{{ row.label }}</span>
        <span class="value">{{ row.value }}</span>
      </div>
      <label v-else-if="row.kind === 'slider'" class="form-slider">
        <span class="line"><span>{{ row.label }}</span><span class="value">{{ row.text }}</span></span>
        <input
          type="range"
          :min="row.min"
          :max="row.max"
          :step="row.step"
          :value="row.value"
          @input="emit('change', row.id, Number(($event.target as HTMLInputElement).value))"
        >
      </label>
      <Checkbox v-else-if="row.kind === 'check'" :model-value="row.value" @update:model-value="emit('change', row.id, $event)">
        {{ row.label }}
      </Checkbox>
      <label v-else-if="row.kind === 'text'" class="form-field">
        <span>{{ row.label }}</span>
        <TextInput
          mono
          :model-value="row.value"
          :placeholder="row.placeholder"
          @update:model-value="emit('change', row.id, $event)"
        />
      </label>
      <div v-else-if="row.kind === 'enum'" class="form-field">
        <label :for="`${formId}-${row.id}`">{{ row.label }}</label>
        <EnumField
          :input-id="`${formId}-${row.id}`"
          :model-value="row.value"
          :options="row.options"
          :label="row.label"
          @update:model-value="emit('change', row.id, $event)"
        />
      </div>
      <div v-else-if="row.kind === 'param'" class="form-field form-param">
        <label :for="`${formId}-${row.id}`">
          {{ paramLabel(row) }}
          <span v-if="paramLabel(row) !== row.id" class="form-param-name">{{ row.id }}</span>
        </label>
        <PanelField
          :id="row.id"
          :input-id="`${formId}-${row.id}`"
          :label="paramLabel(row)"
          :facts="row.facts"
          :meta="row.meta"
          :type="row.type"
          :kind="row.control"
          :rejection="row.rejection"
          :disabled="row.disabled ?? false"
          @draft="emit('change', row.id, $event)"
          @keep="emit('keep', row.id)"
          @take="emit('take', row.id)"
        />
      </div>
      <Button
        v-else-if="row.kind === 'button'"
        class="form-button"
        :variant="row.tone ?? 'default'"
        @click="emit('press', row.id)"
      >
        {{ row.label }}
      </Button>
    </template>
  </div>
</template>

<script setup lang="ts">
// The form the specialist screens share: rows of a few kinds, one under the other, 12 px apart. It holds no value: the
// rows come in, and what the user does goes out (`change`, `press`, and `keep` or `take` for a parameter's conflict), so the
// screen that owns the form owns what it means. A parameter row is a PanelField: the app gives its facts and metadata.
import { useId } from 'vue'
import { Button } from '@flight-deck/design'
import { Checkbox } from '@flight-deck/design'
import { SectionLabel } from '@flight-deck/design'
import { TextInput } from '@flight-deck/design'
import { EnumField } from '@flight-deck/design'
import type { FormRow, FormValue, ParamRow } from '../lib/panelForm'
import PanelField from './PanelField.vue'

defineProps<{
  /** What the form shows, from the top. */
  rows: FormRow[]
}>()

/** Makes the ids of the form's fields its own: two forms on a page may have rows with the same id. */
const formId = useId()

const emit = defineEmits<{
  /** The user changed a row: its id and the new value. */
  change: [id: string, value: FormValue]
  /** The user pressed a button row: its id. */
  press: [id: string]
  /** The user keeps the draft of a parameter row over what the vehicle changed: its id. */
  keep: [id: string]
  /** The user takes the vehicle's new value of a parameter row: its id (the draft is dropped). */
  take: [id: string]
}>()

/**
 * What a parameter row is called: its label, else the metadata's description, else the parameter's name.
 *
 * @param row the row
 * @returns the words
 */
const paramLabel = (row: ParamRow): string => row.label ?? row.meta?.description ?? row.id
</script>
