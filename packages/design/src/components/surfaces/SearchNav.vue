<template>
  <nav class="kit-search-nav" :aria-label="label" @keydown="move">
    <TextInput
      v-model="query"
      class="search"
      type="search"
      :aria-label="searchLabel"
      :placeholder="searchLabel"
      @keydown.enter="pickFirst"
    />
    <slot />
    <ul v-if="rows.length > 0" class="places">
      <li v-for="row in rows" :key="row.id" :data-depth="Math.min(row.depth, 3)">
        <button
          type="button"
          class="place"
          :class="{ group: row.depth === 0 }"
          :data-nav-item="row.id"
          :aria-current="row.id === current ? 'page' : undefined"
          @click="emit('select', row.id)"
        >
          {{ row.label }}
        </button>
      </li>
    </ul>
    <p v-else class="none" role="status">{{ emptyText }}</p>
  </nav>
</template>

<script setup lang="ts">
// The places of a screen with many pages (Setup, Config), as a tree under a search: what is typed keeps the places whose words
// have it, with the places they are in and every place under them. A click, or Enter in the search (the first place kept), says
// which place was chosen: the caller shows it and marks it `current` (`aria-current="page"`). Up, Down, Home and End move the
// focus between the places, and Down from the search to the first of them. The slot is for what the caller shows between the
// search and the places (the state of what the pages are made from). A place made current from elsewhere that the
// search hides clears the search. Domain-free: the words are the caller's.
import { computed, ref, watch } from 'vue'
import { isPlainKey } from '../../lib/keys'
import { type NavNode, navRows } from '../../lib/navTree'
import TextInput from '../controls/TextInput.vue'

const props = defineProps<{
  /** What the navigation is called, for a screen reader ("Setup pages"). */
  label: string
  /** The search field's name and placeholder ("Search the pages"). */
  searchLabel: string
  /** What is said when the search keeps nothing. */
  emptyText: string
  /** The places, in order. */
  items: readonly NavNode[]
  /** The place shown, if any. */
  current?: string | null
}>()

const emit = defineEmits<{
  /** A place was chosen. */
  select: [id: string]
}>()

const query = ref('')
const rows = computed(() => navRows(props.items, query.value))

// A place chosen from elsewhere (the palette) that the search hides clears the search, so the place shown is seen in the list.
watch(() => props.current, id => {
  if (!rows.value.some(row => row.id === id)) {
    query.value = ''
  }
})

/** Chooses the first place the search keeps (Enter in the search). */
function pickFirst(): void {
  const [first] = rows.value
  if (first !== undefined) {
    emit('select', first.id)
  }
}

/**
 * Where a key sends the focus among the places.
 *
 * @param key the key
 * @param from the place that has the focus (-1: the search)
 * @param count how many places there are
 * @returns the place's index, or undefined for a key that does not move it
 */
function target(key: string, from: number, count: number): number | undefined {
  const moves: Record<string, number> = {
    ArrowDown: Math.min(from + 1, count - 1), ArrowUp: Math.max(from - 1, 0), Home: 0, End: count - 1,
  }

  return from < 0 && key !== 'ArrowDown' ? undefined : moves[key]
}

/**
 * Up, Down, Home and End move the focus between the places.
 *
 * @param event the key press
 */
function move(event: KeyboardEvent): void {
  const places = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('button.place')]
  const to = isPlainKey(event) ? target(event.key, places.indexOf(event.target as HTMLElement), places.length) : undefined
  if (to !== undefined && places[to] !== undefined) {
    event.preventDefault()
    places[to].focus()
  }
}
</script>
