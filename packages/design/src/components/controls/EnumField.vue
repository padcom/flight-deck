<template>
  <div class="enum-field" :class="{ plain }">
    <input
      ref="input"
      :disabled="disabled"
      class="kit-input enum-input"
      :class="{ open, named: name !== undefined }"
      :id="inputId"
      role="combobox"
      type="text"
      autocomplete="off"
      :aria-label="inputId ? undefined : label || undefined"
      :tabindex="tabindex"
      :aria-invalid="invalid ? 'true' : undefined"
      :aria-describedby="describedBy"
      aria-autocomplete="list"
      aria-haspopup="listbox"
      :aria-expanded="open ? 'true' : 'false'"
      :aria-controls="open ? listId : undefined"
      :aria-activedescendant="active >= 0 ? `${listId}-${active}` : undefined"
      :value="text"
      @focus="onFocus"
      @click="open = true"
      @input="onInput"
      @keydown="onKey"
      @blur="onBlur"
    >
    <span v-if="!plain" class="enum-badge" aria-hidden="true">{{ badge }}</span>
    <span v-if="nameless" :id="`${listId}-noname`" class="visually-hidden">{{ t('kit.enum.noName') }}</span>
    <span class="chevron-hit" aria-hidden="true" @mousedown.prevent @click.prevent="toggleList">
      <Icon class="chevron" name="chevron-down" />
    </span>
    <!-- A press anywhere in the list (its scrollbar too) does not take the focus from the field, so the list stays open: the
         bar can be dragged and clicked. Only a press outside, Escape, Tab and Enter close it. -->
    <div
      v-if="open" :id="listId" ref="list" class="listbox" role="listbox" popover="manual" :aria-label="label || undefined"
      @mousedown.prevent
    >
      <button
        v-if="custom"
        type="button"
        class="option custom"
        tabindex="-1"
        @mousedown.prevent
        @click="pick(typedNumber(query) ?? 0)"
      >
        <span class="num">{{ query?.trim() }}</span>
        <span>{{ t('kit.enum.useNumber') }}</span>
      </button>
      <button
        v-for="(option, i) in shown"
        :id="`${listId}-${i}`"
        :key="option.value"
        type="button"
        role="option"
        class="option"
        :class="{ active: i === active }"
        :aria-selected="option.value === model ? 'true' : 'false'"
        tabindex="-1"
        @mousedown.prevent
        @click="pick(option.value)"
      >
        <span v-if="!plain" class="num">{{ option.value }}</span>
        <span class="name">{{ option.label }}</span>
        <Icon v-if="option.value === model" class="mark" name="check" />
      </button>
      <div v-if="none" class="none">{{ t('kit.enum.noMatch') }}</div>
    </div>
  </div>
</template>

<script setup lang="ts">
// A field for a value of the vehicle that is a number with names (a failsafe action, a flight mode): it shows the name,
// offers the list, and accepts any number, because a vehicle can hold a value that has no name here; a number with no name is
// shown as it is. Typing filters the list by name or by the start of the number; the arrows move, Enter takes the
// highlighted row (or a typed number), Escape closes, and leaving the field with a number typed uses it. It takes any number
// that is typed, 2.5 and -1 as well: a screen whose value is an integer (or never negative) refuses the others itself.
import { computed, nextTick, ref, useId, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { numberText } from '@flight-deck/numbers'
import { type EnumOption, chosen, isNumber, matching, moved, named, nameOf, offersNumber, typedNumber } from '../../lib/enumField'
import Icon from '../../icons/Icon.vue'
import { rowsPerPage } from '../../lib/menuKeys'
import { useQuietLabels } from '../../lib/quietLabel'

const props = defineProps<{
  /** The options: a number each, and its name. */
  options: EnumOption[]
  /** What the field is, for a screen reader (and for its list). */
  label: string
  /** The id of the field, when a `<label for>` names it: the label is then that one, not `label`. */
  inputId?: string | undefined
  /** The value is not acceptable: said to a screen reader (the reason is in the element `describedby` points to). */
  invalid?: boolean
  /** The id of an element that says more about the field (why it is invalid), read after its name. */
  describedby?: string | undefined
  /** The field cannot be used now (a fieldset round it being disabled is seen too): the list is closed and does not open. */
  disabled?: boolean
  /** Only the options can be chosen: a typed number is taken only when it is one of them (a closed list, as of channels). */
  closed?: boolean
  /** The options are words alone (Select.vue): no number is seen or typed, and the focus opens nothing. */
  plain?: boolean
  /** The field's place in the order of the Tab key. */
  tabindex?: number | undefined
}>()

const model = defineModel<number>({ required: true })

/** How many rows a page is when the list is not laid out (and so cannot say). */
const FALLBACK_PAGE = 5

const { t } = useI18n()
const listId = useId()
const open = ref(false)
const input = ref<HTMLInputElement | null>(null)
const list = useTemplateRef<HTMLElement>('list')
useQuietLabels(input)
/** What is being typed, or null when nothing is (the field then shows the name of the value). */
const query = ref<string | null>(null)
const active = ref(-1)

const name = computed(() => nameOf(props.options, model.value))
/** The field shows a number that has no name: a screen reader is told so (the badge is for the eye). */
const nameless = computed(() => !props.plain && name.value === undefined && query.value === null)
/** What the field is described by: the reason it is invalid, and that its number has no name. */
const describedBy = computed(() => {
  const ids = [props.describedby, nameless.value ? `${listId}-noname` : ''].filter(Boolean)

  return ids.length > 0 ? ids.join(' ') : undefined
})
const unnamed = computed(() => (props.plain ? '' : numberText(model.value)))
const text = computed(() => query.value ?? name.value ?? unnamed.value)
const badge = computed(() => {
  const number = name.value === undefined ? t('kit.enum.noName') : numberText(model.value)

  return query.value === null ? number : ''
})
const shown = computed(() => (props.plain ? named : matching)(props.options, query.value ?? ''))
const custom = computed(() => !props.closed && !props.plain && query.value !== null && offersNumber(props.options, query.value))

/**
 * A typed number the field takes: any number, or in a closed list only one of the options.
 *
 * @param typedText what was typed
 * @returns the number, or undefined
 */
function takenNumber(typedText: string | null): number | undefined {
  const typed = props.plain ? undefined : typedNumber(typedText)

  return props.closed && !props.options.some(option => option.value === typed) ? undefined : typed
}
const none = computed(() => query.value !== null && shown.value.length === 0 && (props.plain || !isNumber(query.value)))

/** Closes the list and forgets what was typed. */
function close(): void {
  open.value = false
  query.value = null
  active.value = -1
}

/**
 * Takes a value, and closes the list.
 *
 * @param value the number
 */
function pick(value: number): void {
  model.value = value
  close()
}

/**
 * The field got the focus: its text is selected, so typing replaces it, and the list opens.
 *
 * @param event the focus event
 */
function onFocus(event: FocusEvent): void {
  (event.target as HTMLInputElement).select()
  open.value = !props.plain
}

/**
 * Something was typed.
 *
 * @param event the input event
 */
function onInput(event: Event): void {
  query.value = (event.target as HTMLInputElement).value
  open.value = true
  active.value = -1
}

/** The field lost the focus: a typed number is used, anything else is let go. */
function onBlur(): void {
  const typed = takenNumber(query.value)
  if (typed === undefined) {
    close()
  } else {
    pick(typed)
  }
}

/**
 * Whether the field cannot be used now: it is disabled, or in a fieldset that is (the `disabled` property of the input does not
 * see that, the `:disabled` selector does).
 *
 * @returns true when a press on it does nothing
 */
const unusable = (): boolean => props.disabled === true || input.value?.matches(':disabled') === true

/**
 * The chevron: opens the list when it is closed, and closes it when it is open, as leaving the field does (a number that is
 * typed is used, as Enter would use it). The press did not take the focus from the field (nor give it: it is given here), so
 * the field has the focus after either. Nothing opens while the field cannot be used (the changes are being written).
 */
function toggleList(): void {
  if (unusable()) {
    return
  }
  if (open.value) {
    onBlur()

    return
  }
  input.value?.focus()
  open.value = true
}

// A list that is open when the field becomes unusable closes (its options are disabled buttons then).
watch(() => props.disabled, disabled => {
  if (disabled) {
    close()
  }
})

/**
 * How many rows the list shows at once, for Page Up and Page Down (a few when it is not laid out).
 *
 * @returns the rows that fit, and at least one
 */
function pageRows(): number {
  const row = list.value?.querySelector<HTMLElement>('[role="option"]')

  return rowsPerPage(list.value, row, FALLBACK_PAGE)
}

/**
 * An arrow key (or Page Up, Page Down): the list opens and the highlight moves.
 *
 * @param event the key event
 */
function arrow(event: KeyboardEvent): void {
  event.preventDefault()
  open.value = true
  active.value = moved(active.value, shown.value.length, event.key, pageRows())
}

// The list is over everything (a dialog, a pane that scrolls), by the field wherever that is: the stylesheet places it.
watch(list, element => element?.showPopover?.())

// The highlighted row is always in view, whichever key moved it (the list scrolls when it has more rows than it shows).
watch(active, async index => {
  await nextTick()
  list.value?.querySelector(`#${listId}-${index}`)?.scrollIntoView?.({ block: 'nearest' })
})

/**
 * Home and End: with the list open and nothing typed, the highlight goes to the first or the last row. While something is typed
 * they are the caret's (to the start or the end of the text), as in any field.
 *
 * @param event the key event
 */
function ends(event: KeyboardEvent): void {
  if (open.value && query.value === null) {
    event.preventDefault()
    active.value = event.key === 'Home' ? 0 : shown.value.length - 1
  }
}

/**
 * Enter: takes the highlighted row, a typed number, or the only row there is. In a list of words alone it first opens the list.
 *
 * @param event the key event
 */
function enter(event: KeyboardEvent): void {
  event.preventDefault()
  const value = chosen(shown.value, active.value, takenNumber(query.value) === undefined ? null : query.value)
  if (value !== undefined) {
    pick(value)
  }
}

/**
 * Escape closes the list, and does nothing else while it does: in a native dialog the browser closes the dialog on Escape
 * as the key's default action (its `cancel` event), which only `preventDefault` stops; `stopPropagation` keeps the key from
 * the listeners round it. Once the list is closed Escape goes on to the dialog.
 *
 * @param event the key event
 */
function escape(event: KeyboardEvent): void {
  if (open.value) {
    event.preventDefault()
    event.stopPropagation()
  }
  close()
}

/**
 * Opens the list.
 *
 * @param event the key event
 */
function openList(event: KeyboardEvent): void {
  event.preventDefault()
  open.value = true
}

// What each key of the field does.
const KEYS: Record<string, (event: KeyboardEvent) => void> = {
  ArrowDown: arrow,
  ArrowUp: arrow,
  PageDown: arrow,
  PageUp: arrow,
  Home: ends,
  End: ends,
  Enter: event => (props.plain && !open.value ? openList : enter)(event),
  Escape: escape,
}

/**
 * A key in a field that is a cell of a table: the table's while the list is closed (with Alt it opens the list), the list's alone
 * while it is open.
 *
 * @param event the key event
 * @returns whether it is the field's
 */
function takenFromTable(event: KeyboardEvent): boolean {
  const taken = open.value || event.altKey
  if (taken) {
    event.stopPropagation()
  }

  return taken
}

/**
 * The keys of the field.
 *
 * @param event the key event
 */
function onKey(event: KeyboardEvent): void {
  const isCell = (event.target as HTMLElement).closest('[role="grid"]') !== null
  if (!isCell || takenFromTable(event)) {
    KEYS[event.key]?.(event)
  }
}
</script>
