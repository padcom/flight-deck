<template>
  <div ref="root" class="kit-menu" @focusout="releaseKey" @pointerdown="releaseKey">
    <Button
      :id="triggerId"
      aria-haspopup="menu"
      :aria-label="triggerLabel"
      :aria-expanded="open ? 'true' : 'false'"
      :aria-controls="open ? listId : undefined"
      @click="toggle"
      @keydown="onTriggerKey"
      @keyup="releaseKey"
    >
      {{ label }}
      <Icon name="chevron-down" />
    </Button>
    <div
      v-if="open"
      :id="listId"
      class="list"
      role="menu"
      :style="room === undefined ? undefined : { maxHeight: `${room}px` }"
      :aria-labelledby="triggerId"
      @keydown="onKey"
      @keyup="releaseKey"
    >
      <button
        v-for="(item, i) in items"
        :key="item.id"
        type="button"
        role="menuitem"
        class="item"
        :class="{ danger: item.danger }"
        :disabled="item.disabled"
        :tabindex="i === active ? 0 : -1"
        @click="choose(item, $event)"
      >
        <span>{{ item.label }}</span>
        <span v-if="item.hint" class="hint">{{ item.hint }}</span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
// A button that opens a list of actions (role=menu): the arrows, Home and End move between the items, a letter goes to the
// next item that starts with it, Enter or Space chooses, Escape closes and puts the focus back on the button, Tab and a click
// elsewhere close. An item that cannot be chosen is skipped. `select` says which item was chosen, by its id. A key that is HELD
// (Enter or Space repeating) never opens the menu or chooses an item: the menu opens and the focus moves to its first item at
// the first press, so the repeats would land on it; only a fresh press counts.
import { nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import Button from '../controls/Button.vue'
import Icon from '../../icons/Icon.vue'
import { type MenuItem, edge, focusAndShow, pageStep, rowsPerPage, step, typeAhead } from '../../lib/menuKeys'

/** How long the letters of type-ahead are remembered (ms). */
const TYPED_MS = 700

/** How many items a page is when the list is not laid out (and so cannot say). */
const FALLBACK_PAGE = 5

const props = defineProps<{
  /** What the button says. */
  label: string
  /** The items, in order. */
  items: MenuItem[]
  /** The name of the button when its text alone is not it (a mode's name says nothing of what it is the mode of). */
  triggerLabel?: string
}>()

const emit = defineEmits<{
  /** An item was chosen: its id. */
  select: [id: string]
}>()

const triggerId = useId()
const listId = useId()
const root = ref<HTMLElement | null>(null)
const open = ref(false)
const active = ref(-1)
/** How high the list may be (px): what the window leaves under the button; it scrolls in that. Unset until it is opened. */
const room = ref<number | undefined>(undefined)
let typed = ''
// True while an Enter or Space is held down and repeating (until it is released).
let held = false
let typedTimer: ReturnType<typeof setTimeout> | undefined

/** Puts the focus on the item that is active, once it is there. */
async function focusActive(): Promise<void> {
  await nextTick()
  // The item is in view whichever key brought it here, and the list moves no more than it must.
  focusAndShow(root.value?.querySelectorAll<HTMLElement>('[role="menuitem"]')[active.value])
}

/** Puts the focus back on the button. */
function focusTrigger(): void {
  root.value?.querySelector<HTMLElement>(`[id="${triggerId}"]`)?.focus()
}

/**
 * Closes the menu.
 *
 * @param back whether the focus goes back to the button (not when it went elsewhere: Tab, a click)
 */
function close(back: boolean): void {
  held = false
  open.value = false
  active.value = -1

  if (back) {
    focusTrigger()
  }
}

/** Never less than this (px): a button at the very bottom of a window has a list that scrolls in a few rows, not in none. */
const LEAST_ROOM = 120

/**
 * What is left of the window between the button and its lower edge, with a margin (the top bar wraps in a narrow window).
 *
 * @returns px, or undefined when the menu cannot be measured
 */
function roomBelow(): number | undefined {
  const rect = root.value?.getBoundingClientRect()

  return rect ? Math.max(LEAST_ROOM, window.innerHeight - rect.bottom - 16) : undefined
}

/**
 * Opens the menu on an item.
 *
 * @param at which item: the first or the last that can be chosen
 */
function openAt(at: 'first' | 'last'): void {
  room.value = roomBelow()
  open.value = true
  active.value = edge(props.items, at)
  void focusActive()
}

/**
 * Whether a key event is the repeat of a held Enter or Space; such a repeat does nothing (its click is cancelled).
 *
 * @param event the key event
 * @returns true for a repeat
 */
function repeated(event: KeyboardEvent): boolean {
  const repeats = event.repeat && (event.key === 'Enter' || event.key === ' ')
  if (repeats) {
    held = true
    event.preventDefault()
  }

  return repeats
}

/** A key was released: a press that comes next is a fresh one. */
function releaseKey(): void {
  held = false
}

/**
 * Whether a click is made by the keyboard (a pointer click has a detail of 1 or more) while an Enter or Space is held: it is the
 * repeat's, and does nothing. A pointer click always counts, whatever `held` says (a key may have been released elsewhere).
 *
 * @param event the click
 * @returns true when it is to be ignored
 */
function ignored(event: MouseEvent): boolean {
  return held && event.detail === 0
}

/**
 * The button was pressed: opens at the first item, or closes. A repeat of a held key does not count.
 *
 * @param event the click
 */
function toggle(event: MouseEvent): void {
  if (ignored(event)) {
    return
  }
  if (open.value) {
    close(false)
  } else {
    openAt('first')
  }
}

/**
 * An arrow on the button opens the menu on its first or last item.
 *
 * @param event the key event
 */
function openByArrow(event: KeyboardEvent): void {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    openAt(event.key === 'ArrowDown' ? 'first' : 'last')
  }
}

/**
 * Keys on the button: the arrows open the menu (the repeat of a held Enter or Space does nothing).
 *
 * @param event the key event
 */
function onTriggerKey(event: KeyboardEvent): void {
  if (!repeated(event)) {
    openByArrow(event)
  }
}

/**
 * An item was chosen.
 *
 * @param item the item
 * @param event the click
 */
function choose(item: MenuItem, event: MouseEvent): void {
  if (ignored(event)) {
    return
  }
  emit('select', item.id)
  close(true)
}

/**
 * Moves the focus to an item.
 *
 * @param at its index (nothing happens for -1)
 */
function go(at: number): void {
  if (at >= 0) {
    active.value = at
    void focusActive()
  }
}

/**
 * A letter: goes to the next item that starts with what was typed lately.
 *
 * @param key the character
 */
function typeLetter(key: string): void {
  clearTimeout(typedTimer)
  typed += key
  typedTimer = setTimeout(() => {
    typed = ''
  }, TYPED_MS)
  go(typeAhead(props.items, active.value, typed))
}

/**
 * Moves the focus by a key, which does nothing else.
 *
 * @param event the key event
 * @param to the item to go to
 */
function moveTo(event: KeyboardEvent, to: number): void {
  event.preventDefault()
  go(to)
}

/**
 * Escape closes the menu and stays here (in a dialog it would close the dialog too).
 *
 * @param event the key event
 */
function escape(event: KeyboardEvent): void {
  event.preventDefault()
  event.stopPropagation()
  close(true)
}

/**
 * How many items a page is: the ones that fit in the list (a few when it is not laid out).
 *
 * @returns the items, at least one
 */
function pageSize(): number {
  const list = root.value?.querySelector<HTMLElement>('[role="menu"]')
  const item = list?.querySelector<HTMLElement>('[role="menuitem"]')

  return rowsPerPage(list, item, FALLBACK_PAGE)
}

/** What each key in the list does (a letter is type-ahead, below). */
const KEYS: Record<string, (event: KeyboardEvent) => void> = {
  ArrowDown: event => moveTo(event, step(props.items, active.value, 1)),
  ArrowUp: event => moveTo(event, step(props.items, active.value, -1)),
  Home: event => moveTo(event, edge(props.items, 'first')),
  End: event => moveTo(event, edge(props.items, 'last')),
  PageDown: event => moveTo(event, pageStep(props.items, active.value, 1, pageSize())),
  PageUp: event => moveTo(event, pageStep(props.items, active.value, -1, pageSize())),
  Escape: escape,
  Tab: () => close(false),
}

/**
 * Whether a key is held with Ctrl, Alt or Meta: a shortcut, not a letter.
 *
 * @param event the key event
 * @returns true for a shortcut
 */
function shortcut(event: KeyboardEvent): boolean {
  return event.ctrlKey || event.metaKey || event.altKey
}

/**
 * Whether a key is a letter (or a digit or a sign) for type-ahead: one character, no Ctrl, Alt or Meta, and not Space (which
 * chooses).
 *
 * @param event the key event
 * @returns true for a character to type ahead with
 */
function isLetter(event: KeyboardEvent): boolean {
  return !shortcut(event) && event.key.length === 1 && event.key !== ' '
}

/**
 * Keys in the list.
 *
 * @param event the key event
 */
function onKey(event: KeyboardEvent): void {
  if (repeated(event)) {
    return
  }
  const action = KEYS[event.key]
  if (action) {
    action(event)
  } else if (isLetter(event)) {
    typeLetter(event.key)
  }
}

/**
 * A press anywhere closes the menu, unless it is inside it.
 *
 * @param event the pointer event
 */
function outside(event: PointerEvent): void {
  if (!root.value?.contains(event.target as Node)) {
    close(false)
  }
}

watch(open, now => {
  if (now) {
    window.addEventListener('pointerdown', outside)
  } else {
    window.removeEventListener('pointerdown', outside)
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', outside)
  clearTimeout(typedTimer)
})
</script>
