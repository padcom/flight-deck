<template>
  <Dialog class="action-picker" :title="t('flight.actionsLayout.pickTitle')" @close="emit('close')">
    <TextInput
      v-model="query"
      data-initial-focus
      :placeholder="t('flight.actionsLayout.search')"
      :aria-label="t('flight.actionsLayout.search')"
      autocomplete="off"
      @keydown.enter.prevent="found[0] && pick(found[0])"
    />
    <div class="list">
      <section v-for="group in groups" :key="group.key" :aria-label="group.label">
        <h3>{{ group.label }}</h3>
        <div class="entries">
          <button
            v-for="entry in group.entries"
            :key="entry.key"
            type="button"
            class="entry"
            :data-action="entry.key"
            @click="pick(entry)"
          >
            {{ entry.label }}
          </button>
        </div>
      </section>
      <p v-if="groups.length === 0" class="muted" role="status">{{ t('flight.actionsLayout.noMatch') }}</p>
    </div>
    <template #actions>
      <Button @click="emit('close')">{{ t('flight.actionsLayout.cancel') }}</Button>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
// What an action of the Actions view is chosen from: every command the palette lists, a row for each of its entries (one per
// flight mode), and the chooser of the vehicle's modes; in the commands' groups, with a search over their words. Enter in the
// search takes the first one found.
import type { Args, Command } from '@flight-deck/commands'
import { Button, Dialog, TextInput } from '@flight-deck/design'
import { useCommands } from '@flight-deck/ui-commands'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

/** An action that can be chosen. */
interface Candidate {
  /** Unique: the command and its arguments. */
  key: string
  /** The command. */
  command: string
  /** Its fixed arguments. */
  args: Args
  /** Its words. */
  label: string
  /** The message of its group. */
  groupKey: string
}

const emit = defineEmits<{
  /** An action was chosen. */
  choose: [action: { command: string, args: Args }]
  /** None was. */
  close: []
}>()

const { t } = useI18n()
const host = useCommands()
const query = ref('')

/**
 * The candidates of a command: its entries, or itself.
 *
 * @param command the command
 * @returns them
 */
function candidatesOf(command: Command<unknown>): Candidate[] {
  const rows = command.entries?.(host.context()) ?? [{ id: command.id, args: {}, label: t(command.labelKey) }]

  return rows.map(row => ({
    key: `${row.id}${JSON.stringify(row.args)}`, command: row.id, args: row.args, label: row.label, groupKey: command.groupKey,
  }))
}

/** The chooser of the vehicle's modes: `vehicle.mode` without a mode. */
const CHOOSER: Candidate = {
  key: 'vehicle.mode{}', command: 'vehicle.mode', args: {}, label: t('flight.actionsLayout.modeChooser'),
  groupKey: 'cmd.group.vehicle',
}
const all = [CHOOSER, ...host.registry.list().filter(command => command.listed !== false).flatMap(candidatesOf)]
const words = computed(() => query.value.toLowerCase().split(/\s+/u))

/**
 * Whether a candidate has every word that is searched for.
 *
 * @param candidate it
 * @returns true when it has
 */
function matches(candidate: Candidate): boolean {
  const label = candidate.label.toLowerCase()

  return words.value.every(word => label.includes(word))
}

const found = computed(() => all.filter(matches))

/**
 * The candidates found of a group.
 *
 * @param key the group's message
 * @returns them
 */
const inGroup = (key: string): Candidate[] => found.value.filter(one => one.groupKey === key)

const groups = computed(() => [...new Set(found.value.map(one => one.groupKey))].map(key => ({
  key, label: t(key), entries: inGroup(key),
})))

/**
 * An action was chosen.
 *
 * @param candidate it
 */
function pick(candidate: Candidate): void {
  emit('choose', { command: candidate.command, args: candidate.args })
}
</script>

<style lang="postcss" scoped>
.list {
  display: grid;
  gap: var(--space-3);
  max-height: 60vh;
  overflow-y: auto;
}

h3 {
  margin: 0 0 var(--space-1);
  font-size: var(--font-size-section);
  color: var(--color-text-muted);
  text-transform: uppercase;
  letter-spacing: var(--letter-spacing-section);
}

.entries {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr));
  gap: var(--space-1);
}

.entry {
  padding: var(--space-1) var(--space-2);
  font: inherit;
  color: var(--color-text);
  text-align: left;
  cursor: pointer;
  background: none;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
}

.entry:hover,
.entry:focus-visible {
  background: var(--color-surface-raised);
  border-color: var(--color-border);
}

.muted {
  color: var(--color-text-muted);
}
</style>
