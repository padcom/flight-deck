<template>
  <!-- No heading to the eye (the button says how many); the region keeps its name for a screen reader. -->
  <section class="staged" :aria-label="t('forms.staged.region')">
    <ul v-if="rows.length > 0" ref="list" class="staged-list">
      <li v-for="row in rows" :key="row.change.id" class="staged-row" :class="row.change.write" :data-id="row.change.id">
        <!-- The name selects the parameter, so that its value can be edited again (or put back, which takes the change out). -->
        <button type="button" class="name" @click="emit('select', row.change.id)">{{ row.change.id }}</button>
        <span class="values">
          <span class="from">{{ fromText(row.change) }}</span>
          →
          <span class="to">{{ textsOf(row.change.from, row.change.to)(row.change.to) }}</span>
        </span>
        <span v-if="row.line" class="line" :class="row.line.tone">{{ row.line.text }}</span>
        <!-- A trash can at the right of the row; its name says which parameter it takes out. -->
        <button
          v-if="row.discardable"
          type="button"
          class="discard"
          :aria-label="t('forms.staged.discard', { id: row.change.id })"
          :title="t('forms.staged.discard', { id: row.change.id })"
          @click="discard(row.change.id)"
        >
          <Icon name="trash" />
        </button>
      </li>
    </ul>
    <!-- Always in the page, so that how the writing went is read out. -->
    <p class="staged-status" role="status" :class="{ quiet: !summary.polite }">{{ summary.polite }}</p>
    <p class="staged-status warn" role="alert" :class="{ quiet: !summary.urgent }">{{ summary.urgent }}</p>
    <!-- Why the app refuses the write now (the vehicle may be armed, no vehicle), when it says. -->
    <p v-if="refusal" class="staged-status warn staged-refused" role="alert">{{ refusal }}</p>
    <Button class="write-staged" variant="primary" :disabled="!writable" @click="emit('write', pending.map(change => change.id))">
      {{ t('forms.staged.write', { count: pending.length }) }}
    </Button>
  </section>
</template>

<script setup lang="ts">
// The changes to be written together, from Drone Configurator (MIT): each with the value on the vehicle and the value to write,
// a way to take it out, and, while it is written or when the vehicle rejected it, how it went in words with a mark. "Write N and
// verify" says `write` with the parameters to write; nothing is written until it is pressed. The changes are the parameters'
// facts (a draft that is not the vehicle's value, a write under way or rejected): the caller keeps them, writes, and gives the
// new facts back. (Drone Configurator's queue, its armed checks and its toasts are the app's here.)
import { Button, Icon } from '@flight-deck/design'
import { type FieldFacts, textsOf } from '@flight-deck/param-metadata'
import { computed, nextTick, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { changesOf, linesFor, summaryOf } from '../../lib/stagedChanges'

const props = withDefaults(defineProps<{
  /** The facts of each parameter, by name. */
  facts: Readonly<Record<string, FieldFacts>>
  /** Why the vehicle rejected a write, by name. */
  rejections?: Readonly<Record<string, string>>
  /** Nothing can be written now, for the app's reasons (a download under way, no vehicle). */
  disabled?: boolean
  /** Why a write is refused now, said at once (the vehicle may be armed), if it is. */
  refusal?: string | null
}>(), { rejections: () => ({}), disabled: false, refusal: null })

const emit = defineEmits<{
  /** A parameter's name was pressed: the caller selects it. */
  select: [id: string]
  /** A change was taken out: the caller drops the draft. */
  discard: [id: string]
  /** "Write N and verify": the caller writes these parameters' drafts. */
  write: [ids: string[]]
  /** The focus has nowhere to go in the list (its last change was taken out): the caller puts it in the value field. */
  empty: []
}>()

const { t } = useI18n()

/**
 * The value a change is from.
 *
 * @param change the change
 * @param change.from the value now, if there is one
 * @param change.to the value wanted
 * @returns the text
 */
function fromText({ from, to }: { from: number | undefined, to: number }): string {
  return from === undefined ? t('forms.import.noValue') : textsOf(from, to)(from)
}

const changes = computed(() => changesOf(props.facts))
const rows = computed(() => linesFor(changes.value, props.rejections, t))
const summary = computed(() => summaryOf(changes.value, props.rejections, t))
const writing = computed(() => changes.value.some(change => change.write === 'writing'))
const pending = computed(() => changes.value.filter(change => change.write !== 'writing'))
const writable = computed(() => !props.disabled && !writing.value && pending.value.length > 0)
const list = ref<HTMLElement | null>(null)

/**
 * Gives the focus to the trash can of the row at `at` (the one that took the place of a row that went), else of the one
 * before it, else of any other; with none left, says `empty`.
 *
 * @param at where the row that went was
 */
function focusNear(at: number): void {
  const left = [...(list.value?.querySelectorAll('.staged-row') ?? [])]
  const nearest = [...left.slice(at), ...left.slice(0, at).reverse()]
  const button = nearest.map(row => row.querySelector<HTMLElement>('.discard')).find(Boolean)

  if (button) {
    button.focus()
  } else {
    emit('empty')
  }
}

/**
 * Takes a change out, and gives the focus to the trash can of the row that took its place: the button that had the focus is
 * gone, and the focus must not fall back to the page.
 *
 * @param id the parameter whose change is taken out
 */
async function discard(id: string): Promise<void> {
  const at = rows.value.findIndex(row => row.change.id === id)
  emit('discard', id)
  await nextTick()
  focusNear(at)
}
</script>
