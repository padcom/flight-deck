<template>
  <section class="forms-sample">
    <h3>{{ t('samples.forms.title') }}</h3>
    <p class="muted">{{ t('samples.forms.note') }}</p>
    <PanelForm
      class="forms-sample-form"
      :rows="rows"
      @change="changed"
      @keep="answer($event, true)"
      @take="answer($event, false)"
      @press="press"
    />
  </section>
</template>

<script setup lang="ts">
// The parameter forms of @flight-deck/ui-forms: a PanelForm over made-up parameters (a number with a range and a unit, a choice,
// a bitmask, one the vehicle sets itself), holding their facts as an app does: a draft as the person changes a field, and a
// write that the sample's vehicle reads back at once.
import type { FieldFacts } from '@flight-deck/param-metadata'
import { type FormRow, type FormValue, PanelForm } from '@flight-deck/ui-forms'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { DEMO_PARAMS, answered, drafted, initialFacts, written } from './demoParams'
import './samples.css'

const { t } = useI18n()
const facts = ref<Record<string, FieldFacts>>(initialFacts(DEMO_PARAMS))

const rows = computed<FormRow[]>(() => [
  { kind: 'head', id: 'head', text: t('samples.forms.head') },
  ...DEMO_PARAMS.map((param): FormRow => ({
    kind: 'param',
    id: param.id,
    facts: facts.value[param.id] ?? initialFacts([param])[param.id]!,
    meta: param.meta,
    type: param.type,
  })),
  { kind: 'button', id: 'write', label: t('samples.forms.write'), tone: 'primary' },
])

/**
 * Changes the facts of one parameter.
 *
 * @param id the parameter
 * @param change what becomes of its facts
 */
function update(id: string, change: (old: FieldFacts) => FieldFacts): void {
  const old = facts.value[id]
  if (old !== undefined) {
    facts.value = { ...facts.value, [id]: change(old) }
  }
}

/**
 * A field was changed: a draft of its parameter.
 *
 * @param id the parameter
 * @param value the new value
 */
function changed(id: string, value: FormValue): void {
  update(id, old => drafted(old, Number(value)))
}

/**
 * A conflict was answered.
 *
 * @param id the parameter
 * @param keep whether the draft is kept
 */
function answer(id: string, keep: boolean): void {
  update(id, old => answered(old, keep))
}

/** Write was pressed: every draft is written. */
function press(): void {
  facts.value = Object.fromEntries(Object.entries(facts.value).map(([id, old]) => [id, written(old)]))
}
</script>
