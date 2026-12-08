<template>
  <section class="shortcuts" :aria-label="title" data-screen="Shortcuts">
    <h2 class="title">{{ title }}</h2>
    <div class="row">
      <label><span class="words">{{ t('keys.search') }}</span><TextInput v-model="query" data-testid="keys-search" /></label>
      <CommandButton command="keys.resetAll" icon-position="none" />
      <CommandButton command="keys.export" icon-position="none" />
      <CommandButton command="keys.import" icon-position="none" />
    </div>
    <table class="list">
      <thead><tr><th scope="col">{{ t('keys.command') }}</th><th scope="col">{{ t('keys.keys') }}</th><th /></tr></thead>
      <tbody>
        <tr v-for="row in rows" :key="row.key" :data-shortcut="row.id">
          <td>{{ row.label }}<span v-if="row.scope !== GLOBAL" class="words"> ({{ t(`keys.scope.${row.scope}`) }})</span></td>
          <td>
            <template v-if="isCaptured(row)">
              <span v-if="taken === null" role="status">{{ t(problem ?? 'keys.press') }}</span>
              <span v-else role="status">{{ t('keys.taken', { keys: taken.chord, name: taken.name }) }}</span>
            </template>
            <kbd v-else>{{ row.chord }}</kbd>
          </td>
          <td class="buttons">
            <template v-if="isCaptured(row)">
              <Button v-if="taken !== null" data-testid="keys-move" @click="move(row)">{{ t('keys.move') }}</Button>
              <Button @click="end">{{ t('keys.cancel') }}</Button>
            </template>
            <template v-else>
              <Button :aria-label="t('keys.changeOf', { name: row.label })" @click="begin(row)">{{ t('keys.change') }}</Button>
              <Button v-if="row.chord !== ''" :aria-label="t('keys.removeOf', { name: row.label })" @click="give(row, '')">
                {{ t('keys.remove') }}
              </Button>
              <Button v-if="isChanged(row)" :aria-label="t('keys.resetOf', { name: row.label })" @click="reset(row)">
                {{ t('keys.reset') }}
              </Button>
            </template>
          </td>
        </tr>
      </tbody>
    </table>
  </section>
</template>

<script setup lang="ts">
// The keyboard shortcuts (R29): every command with its keys, found by its words or its keys. New keys are pressed; keys that
// another command has are said to be, and are moved when the user says so. Escape leaves the keys as they are.
import { useEventListener } from '@vueuse/core'
import { type Args, type Command, GLOBAL, bindingProblem, bindingSlot, chordOf, formatChord } from '@flight-deck/commands'
import { Button, TextInput } from '@flight-deck/design'
import { CommandButton, useCommandRunner, useCommands } from '@flight-deck/ui-commands'
import { computed, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { type Slot, useShortcuts } from '../shortcuts'
import { type ShortcutRow, shortcutRows } from './shortcutRows'

defineProps<{
  /** Its title. */
  title: string
}>()

/** The keys that are no shortcut by themselves. */
const ONLY_MODIFIERS = ['Control', 'Alt', 'Shift', 'Meta']
const { t } = useI18n()
const host = useCommands()
const run = useCommandRunner()
const shortcuts = useShortcuts()
const { capturing } = shortcuts
const query = ref('')
/** What is wrong with the keys pressed. */
const problem = ref<string | null>(null)
/** The keys pressed that another command has. */
const taken = ref<{ chord: string, name: string, by: Slot } | null>(null)
const rows = computed(() => shortcutRows({
  commands: host.registry.list(), bindings: shortcuts.bindings.value, context: host.context(), say: key => t(key),
}, query.value))

/**
 * Whether a row is the one whose new keys are waited for.
 *
 * @param row the row
 * @returns true when it is
 */
function isCaptured(row: ShortcutRow): boolean {
  return capturing.value !== null && bindingSlot(capturing.value) === bindingSlot(row)
}

/**
 * Whether the user changed a row's keys.
 *
 * @param row the row
 * @returns true when they did
 */
function isChanged(row: ShortcutRow): boolean {
  return shortcuts.changes.value.some(change => bindingSlot(change) === bindingSlot(row))
}

/** Waits for keys no more. */
function end(): void {
  capturing.value = null
  taken.value = null
  problem.value = null
}

/**
 * Waits for a row's new keys.
 *
 * @param row the row
 */
function begin(row: ShortcutRow): void {
  const { id, args, scope } = row
  end()
  capturing.value = { id, args, scope }
}

/**
 * The arguments that name a shortcut.
 *
 * @param slot the shortcut
 * @returns the arguments
 */
function named(slot: Slot): Args {
  return { id: slot.id, args: JSON.stringify(slot.args), scope: slot.scope }
}

/**
 * Gives a command its keys.
 *
 * @param slot the command
 * @param chord the keys ('' for none)
 */
function give(slot: Slot, chord: string): void {
  void run('keys.set', { ...named(slot), chord })
  end()
}

/**
 * Puts a command's default keys back.
 *
 * @param slot the command
 */
function reset(slot: Slot): void {
  void run('keys.reset', named(slot))
}

/**
 * Takes the keys from the command that has them.
 *
 * @param row the row they are for
 */
function move(row: ShortcutRow): void {
  const { chord, by } = taken.value!
  give(by, '')
  give(row, chord)
}

/**
 * Gives keys to the command they are waited for, unless another has them.
 *
 * @param slot the command
 * @param chord the keys
 */
function offer(slot: Slot, chord: string): void {
  problem.value = bindingProblem(host.registry.get(slot.id) as Command<unknown>, chord)

  if (problem.value !== null) {
    return
  }
  const other = shortcuts.holder(chord, slot.scope)
  if (other === undefined || bindingSlot(other) === bindingSlot(slot)) {
    give(slot, chord)
  } else {
    taken.value = { chord, by: other, name: t(host.registry.get(other.id)!.labelKey) }
  }
}

/**
 * Takes the keys pressed for a command; Escape leaves them as they are.
 *
 * @param slot the command
 * @param event the press
 */
function taking(slot: Slot, event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    end()
  } else {
    offer(slot, formatChord(chordOf(event)))
  }
}

/**
 * Keys were pressed.
 *
 * @param event the press
 */
function pressed(event: KeyboardEvent): void {
  const slot = taken.value === null ? capturing.value : null
  if (slot === null || ONLY_MODIFIERS.includes(event.key)) {
    return
  }
  event.preventDefault()
  event.stopPropagation()
  taking(slot, event)
}

useEventListener('keydown', pressed, { capture: true })
onBeforeUnmount(end)
</script>

<style lang="postcss" scoped>
.shortcuts {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  padding: var(--space-4) var(--space-6);
}

.title {
  margin: 0;
  font-size: var(--font-size-lg);
  font-weight: 600;
}

.row,
.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  align-items: end;
}

.row label {
  display: flex;
  gap: var(--space-2);
  align-items: center;
}

.words {
  color: var(--color-text-muted);
}

.list {
  max-width: 900px;
  border-collapse: collapse;
}

.list th,
.list td {
  padding: var(--space-1) var(--space-2);
  text-align: left;
  border-bottom: 1px solid var(--color-border);
}
</style>
