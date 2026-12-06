<template>
  <section v-if="id !== null" class="param-description" :aria-labelledby="`${uid}-heading`">
    <SectionLabel :id="`${uid}-heading`">{{ t('forms.description.heading') }}</SectionLabel>
    <p v-if="block.hint" class="hint">{{ block.hint }}</p>
    <!-- The text, the rows and the related parameters scroll inside the block, so that a long explanation does not push the rest
         of the detail away; the box takes the focus so that a keyboard can scroll it. -->
    <div v-if="hasBody" class="body" role="group" tabindex="0" :aria-label="t('forms.description.heading')">
      <p v-if="block.text" class="text">{{ block.text }}</p>
      <dl v-if="block.rows.length > 0" class="rows">
        <div v-for="row in block.rows" :key="row.label" class="row">
          <dt>{{ row.label }}</dt>
          <dd>
            <span v-for="item in row.items" :key="item" class="item">{{ item }}</span>
          </dd>
        </div>
      </dl>
      <!-- The last part: the other parameters of the same group, a line each: the name (pressed to select it) and, at the right,
           what it is in a few words (cut short with an ellipsis, in full as its tooltip; empty without metadata). -->
      <div v-if="related.length > 0" class="related">
        <h3 class="related-label">{{ t('forms.editor.related') }}</h3>
        <ul class="related-list">
          <li v-for="item in related" :key="item.id" class="related-line">
            <button type="button" class="related-item" @click="emit('select', item.id)">{{ item.id }}</button>
            <span class="related-text" :title="item.text || undefined">{{ item.text }}</span>
          </li>
        </ul>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
// The Description block of the parameter detail, from Drone Configurator (MIT): what the loaded metadata says about a parameter
// in full (the long text, the range and the rest; its name and short description are at the top of the detail) and, as the last
// part, the other parameters of its group. Without metadata for it, one line says so. A related parameter that is pressed is
// said (`select`): the caller selects it.
import { SectionLabel } from '@flight-deck/design'
import { type GroupBy, type Metadata, type ParamEntry, groupingFor, relatedTo } from '@flight-deck/param-metadata'
import { computed, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import { descriptionOf } from '../../lib/paramDescription'

const props = withDefaults(defineProps<{
  /** The parameter described (null: none selected, and the block is not there). */
  id: string | null
  /** The vehicle's parameters, for the related ones. */
  params?: readonly ParamEntry[]
  /** What the metadata says of the parameters (empty: none loaded). */
  metadata?: Metadata
  /** How the groups are made (the related parameters are of the same group). */
  groupBy?: GroupBy
}>(), { params: () => [], metadata: () => new Map(), groupBy: 'name' })

const emit = defineEmits<{
  /** A related parameter was pressed: the caller selects it. */
  select: [id: string]
}>()

const { t } = useI18n()
const uid = useId()
const block = computed(() => {
  const meta = props.id === null ? undefined : props.metadata.get(props.id)

  return descriptionOf(meta, props.metadata.size > 0, t)
})
const related = computed(() => {
  const named = props.params.map(param => ({ id: param.name }))
  const ids = props.id === null ? [] : relatedTo(named, props.id, groupingFor(props.groupBy, props.metadata))

  return ids.map(id => ({ id, text: props.metadata.get(id)?.description ?? '' }))
})
// The box that scrolls is there when there is anything to put in it.
const hasBody = computed(() => Boolean(block.value.text) || block.value.rows.length > 0 || related.value.length > 0)
</script>
