<template>
  <component
    :is="isLink ? 'a' : 'button'"
    v-if="cmd"
    class="command-button"
    :class="classes"
    :href="asLink ? href : undefined"
    :type="isLink ? undefined : 'button'"
    :role="isLink && !asLink ? 'link' : undefined"
    :tabindex="isLink && !asLink ? 0 : undefined"
    :aria-disabled="reason !== null ? 'true' : undefined"
    :aria-current="current ? 'page' : undefined"
    :aria-describedby="reason !== null ? reasonId : undefined"
    :aria-label="onlyIcon ? label : undefined"
    :title="title"
    :data-command-button="cmd.id"
    @click="press"
  >
    <template v-for="part in parts" :key="part">
      <span v-if="part === 'icon'" :class="look === 'rail' ? 'rail-icon' : 'command-button-icon'" aria-hidden="true">
        <Icon :name="cmd.icon as IconName" />
      </span>
      <span v-else :class="[look === 'rail' ? 'rail-label' : 'command-button-label', { 'visually-hidden': onlyIcon }]">
        {{ label }}
      </span>
    </template>
    <slot />
    <!-- Hidden from the page (it is not part of the button's text), still the button's description for a screen reader. -->
    <span v-if="reason !== null" :id="reasonId" hidden>{{ reason }}</span>
  </component>
</template>

<script setup lang="ts">
import type { Args, Command } from '@flight-deck/commands'
import { Icon, type IconName } from '@flight-deck/design'
import { computed, useId } from 'vue'
import { useCommands } from '../host'
import { hintFor } from '../keys'
import { useCommandRunner } from '../useCommandRunner'

// A button that is a command: its words, its icon, whether it is the current one, whether it may be pressed (and why not) and
// its keys come from the command, and a press runs it through the registry, `invoke(id, {})` (so the palette, the keys and
// the buttons agree). With a command that leads somewhere (it has an `href`) it is a real link: a middle click or Ctrl+click
// opens it as a link does, a normal click runs the command, and the current one is marked `aria-current="page"`. A command
// that may not run is `aria-disabled` (not a native disabled button: that cannot be focused, so its reason could not be
// reached and the focus would be lost when a button turns off under it), described by its reason, and does nothing when
// pressed. The look and the place of the icon are two props that change nothing of what it says or does. With fixed arguments
// (`args`) it is a button for one palette entry of the command (a flight mode), usually with its own words (`label`).
const props = withDefaults(defineProps<{
  /** The command, or its id. */
  command: string | Command<unknown>
  /** How it is drawn: the app's rail, or one of the kit button's variants (`default` is the kit's outline). */
  look?: 'rail' | 'default' | 'primary' | 'flight' | 'plain'
  /** Where the icon is, relative to the words: `none` for the words alone. */
  iconPosition?: 'top' | 'left' | 'right' | 'bottom' | 'none'
  /** Only the icon is seen: the words stay as the accessible name and the tooltip. Needs an icon. */
  iconOnly?: boolean
  /** Fixed arguments the command runs with (one button per flight mode): what it may do, its keys and its press use them. */
  args?: Args
  /** Words of the caller's instead of the command's (the name of the mode a button with fixed arguments sets). */
  label?: string
}>(), { look: 'default', iconPosition: 'top', iconOnly: false, args: () => ({}) })

const host = useCommands()
const run = useCommandRunner()
const reasonId = `command-button-${useId()}-reason`

// The command object: given, or found by its id (none: nothing is drawn).
const cmd = computed(() => (typeof props.command === 'string' ? host.registry.get(props.command) : props.command))
const label = computed(() => props.label ?? (cmd.value ? host.say(cmd.value.buttonLabelKey ?? cmd.value.labelKey) : ''))
const reason = computed(() => {
  const a = cmd.value?.isEnabled(host.context(), props.args)

  return a && !a.enabled ? host.say(a.reasonKey, a.reasonParams) : null
})
const current = computed(() => cmd.value?.isActive?.(host.context()) ?? false)
const hint = computed(() => (cmd.value ? hintFor(host.bindings(), { id: cmd.value.id, args: props.args }, host.mac) : ''))

/**
 * The address a real link points to: the host's (the router knows the base), or the route as it is.
 *
 * @param route the command's route, if it leads somewhere
 * @returns the address, or undefined for a command that leads nowhere
 */
function hrefOf(route: string | undefined): string | undefined {
  return route === undefined ? undefined : (host.hrefOf?.(route) ?? route)
}

const href = computed(() => hrefOf(cmd.value?.href))
// A command that leads somewhere is always the same element, an <a>: replacing it by a <button> when the command turns off
// would lose the focus. While it may run it has its href (a real link); while it may not it has none, so that nothing opens,
// and it is kept focusable (a link without an href is not) and still a link for a screen reader, `aria-disabled` as any other.
const isLink = computed(() => href.value !== undefined)
const asLink = computed(() => isLink.value && reason.value === null)

/** Without an icon there is nothing to put by the words. */
const position = computed(() => (cmd.value?.icon === undefined ? 'none' : props.iconPosition))
// Only the icon is seen when it was asked for and the command has one: without an icon the words stay (nothing else is drawn).
const onlyIcon = computed(() => props.iconOnly && cmd.value?.icon !== undefined)

// The tooltip: the words when only the icon is seen, and the keys when it has some.
const title = computed(() => {
  const parts = [onlyIcon.value ? label.value : '', hint.value === '' ? '' : `(${hint.value})`].filter(Boolean)

  return parts.length === 0 ? undefined : parts.join(' ')
})

// The icon and the words in the order they are read: the icon first for top and left, the words first for bottom and right.
const parts = computed(() => {
  if (position.value === 'none') {
    return ['label']
  }

  return ['bottom', 'right'].includes(position.value) ? ['label', 'icon'] : ['icon', 'label']
})

// `plain` draws nothing of its own: the caller's class gives the look. The rail's classes are the app's (its frame).
const LOOK_CLASSES: Record<string, string[]> = {
  rail: ['rail-item'],
  default: ['kit-button'],
  primary: ['kit-button', 'primary'],
  flight: ['kit-button', 'flight'],
  plain: [],
}

const classes = computed(() => [LOOK_CLASSES[props.look], `icon-${position.value}`, { 'icon-only': onlyIcon.value }])

/**
 * Whether a click is the browser's to handle: on a link, a middle click or a modifier held (open in a new tab or window).
 *
 * @param event the click
 * @returns true when it is
 */
function leftToBrowser(event: MouseEvent): boolean {
  const modifier = [event.ctrlKey, event.shiftKey, event.altKey, event.metaKey].some(Boolean)

  return asLink.value && (event.button !== 0 || modifier)
}

/**
 * A press: nothing happens while the command may not run (the button stays focusable and says why); a link that is opened some
 * other way (a middle click, Ctrl, Shift, Alt or Cmd) is left to the browser; anything else runs the command.
 *
 * @param event the click
 */
function press(event: MouseEvent): void {
  if (reason.value !== null) {
    event.preventDefault()

    return
  }
  if (cmd.value && !leftToBrowser(event)) {
    event.preventDefault()
    void run(cmd.value.id, props.args)
  }
}
</script>
