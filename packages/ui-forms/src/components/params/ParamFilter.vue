<template>
  <div class="param-search">
    <Icon name="search" />
    <input
      ref="field"
      class="param-search-input"
      :value="query"
      :placeholder="t('forms.params.filter')"
      :aria-label="t('forms.params.filter')"
      :title="t('forms.params.filter')"
      autocomplete="off"
      @input="query = ($event.target as HTMLInputElement).value"
      @keydown.enter="openSelected"
      @keydown.esc="clearSearch"
      @keydown="moveSelection"
    >
    <button
      v-if="query !== ''"
      type="button"
      class="clear-filter"
      :aria-label="t('forms.params.clearSearch')"
      @click="query = ''"
    >
      <Icon name="close" />
    </button>
  </div>
  <!-- What the app puts beside the search (the button that downloads the list again: a command of the app's). -->
  <slot />
</template>

<script setup lang="ts">
// The search of the parameter list, by name or by what a parameter does, with a way to clear it, from Drone Configurator (MIT).
// The text is the caller's (`v-model`). Up, Down, Page Up and Page Down move the list's selected row while the typing goes on:
// the caller gives `navigate` (the ParamTable's `move`, which says whether the selection moved). Enter says `open` (the caller
// gives the list the focus), Escape clears the search. A command of the app's can put the focus here (`focus`).
import { Icon } from '@flight-deck/design'
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps<{
  /** Moves the list's selection for a key; says whether it did (false: the list has no rows, or the key moves nothing). */
  navigate?: ((key: string) => boolean) | undefined
}>()

const emit = defineEmits<{
  /** Enter in the search: the selected result is opened (the caller gives the list the focus). */
  open: []
}>()

/** What is searched for. */
const query = defineModel<string>({ default: '' })

const { t } = useI18n()
const field = ref<HTMLInputElement | null>(null)

/** The keys that move the selected row of the list from the search (Home and End are the caret's). */
const LIST_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown'])

/**
 * Up, Down, Page Up and Page Down in the search move the selected row of the list, and the focus stays here; the caret does not
 * move. Not with a modifier (Shift extends the selection of the text), not during an input method's composition, and not when the
 * list has no rows.
 *
 * @param event the key press
 */
function moveSelection(event: KeyboardEvent): void {
  const taken = [event.altKey, event.ctrlKey, event.metaKey, event.shiftKey, event.isComposing, !LIST_KEYS.has(event.key)]
  if (!taken.some(Boolean) && props.navigate?.(event.key) === true) {
    event.preventDefault()
  }
}

/**
 * Enter in the search opens the selected result. The Enter that ends an input method's composition and the repeats of a key held
 * down are not it.
 *
 * @param event the key press
 */
function openSelected(event: KeyboardEvent): void {
  if (!event.isComposing && !event.repeat) {
    emit('open')
  }
}

/**
 * Escape in the search clears it (the whole list comes back, the focus stays). With nothing typed the key is left to the rest of
 * the page.
 *
 * @param event the key press
 */
function clearSearch(event: KeyboardEvent): void {
  if (query.value !== '' && !event.isComposing) {
    event.preventDefault()
    event.stopPropagation()
    query.value = ''
  }
}

/** Puts the focus in the search, with its text selected. */
function focus(): void {
  field.value?.focus()
  field.value?.select()
}

defineExpose({
  /** Puts the focus in the search, with its text selected. */
  focus,
})
</script>
