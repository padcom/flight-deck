<template>
  <section class="actions-page" :aria-label="title" data-screen="ActionsLayout">
    <h2 class="title">{{ title }}</h2>
    <p class="words">{{ t('flight.actionsLayout.help') }}</p>
    <div class="row">
      <CommandButton command="actions.group.add.ask" icon-position="left" />
      <CommandButton command="actions.reset" icon-position="left" />
    </div>
    <section
      v-for="(group, g) in rows" :key="group.id" class="group" :data-action-group="group.id" :aria-label="group.title"
    >
      <div class="head">
        <TextInput
          :model-value="group.title"
          :aria-label="t('flight.actionsLayout.groupName')"
          data-testid="group-name"
          @change="rename(group.id, $event)"
        />
        <Button :disabled="g === 0" :aria-label="t('flight.actionsLayout.up')" @click="moveGroup(group.id, g - 1)">
          <Icon name="chevron-up" />
        </Button>
        <Button
          :disabled="g === rows.length - 1" :aria-label="t('flight.actionsLayout.down')" @click="moveGroup(group.id, g + 1)"
        >
          <Icon name="chevron-down" />
        </Button>
        <CommandButton command="actions.group.remove" :args="{ group: group.id }" icon-only icon-position="left" />
      </div>
      <ol class="items">
        <li v-for="(item, at) in group.items" :key="`${at}:${item.command}`" :data-action="item.command">
          <span class="name">
            {{ item.name }}
            <span v-if="item.detail !== ''" class="words">{{ item.detail }}</span>
          </span>
          <Button :aria-label="t('flight.actionsLayout.changeOf', { name: item.name })" @click="change(group.id, at)">
            {{ t('flight.actionsLayout.change') }}
          </Button>
          <Button :disabled="at === 0" :aria-label="t('flight.actionsLayout.up')" @click="move(group.id, at, group.id, at - 1)">
            <Icon name="chevron-up" />
          </Button>
          <Button
            :disabled="at === group.items.length - 1"
            :aria-label="t('flight.actionsLayout.down')"
            @click="move(group.id, at, group.id, at + 1)"
          >
            <Icon name="chevron-down" />
          </Button>
          <Select
            v-if="rows.length > 1"
            :model-value="group.id"
            :options="places"
            :aria-label="t('flight.actionsLayout.moveTo')"
            @update:model-value="to => to !== group.id && move(group.id, at, to, groupItems(to))"
          />
          <CommandButton command="actions.remove" :args="{ group: group.id, at }" icon-only icon-position="left" />
        </li>
      </ol>
      <div>
        <Button data-testid="action-add" @click="layout.choosing.value = group.id">
          <Icon name="plus" /> {{ t('flight.actionsLayout.add') }}
        </Button>
      </div>
    </section>
  </section>
  <ActionPicker v-if="layout.choosing.value !== null" @choose="picked" @close="layout.choosing.value = null" />
  <ActionEditor
    v-if="editing !== null" :item="editing.item" :adding="editing.at === null" @save="save" @close="editing = null"
  />
</template>

<script setup lang="ts">
// The Actions view's layout, on a page of Flight Deck's own: its groups in order, each named and moved and taken out, and their
// actions, added from the commands (a button's name, and the values of a command that takes some, in a dialog), changed, moved
// within a group or to another, and taken out. Each change is a command.
import type { Args } from '@flight-deck/commands'
import { Button, Icon, Select, TextInput } from '@flight-deck/design'
import { CommandButton, useCommandRunner, useCommands } from '@flight-deck/ui-commands'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useVehicle } from '../backend/vehicle'
import { listLabel, ownLabel, unnamed } from '../flight/actionLabels'
import { type ActionItem, useActionsLayout } from '../flight/actionsLayout'
import ActionEditor from './ActionEditor.vue'
import ActionPicker from './ActionPicker.vue'

defineProps<{
  /** Its title. */
  title: string
}>()

const { t } = useI18n()
const host = useCommands()
const run = useCommandRunner()
const layout = useActionsLayout()
const source = { vehicle: useVehicle(), say: t, context: host.context(), find: (id: string) => host.registry.get(id) }
/** The action being added (`at` null) or changed, in its group. */
const editing = ref<{ group: string, at: number | null, item: ActionItem } | null>(null)

/**
 * What a list says of an action besides its name: the command's words when it was named, and the values it runs with when
 * nothing else says them (a flight mode's name does).
 *
 * @param item the action
 * @returns the words ('' for none)
 */
function detailOf(item: ActionItem): string {
  const own = item.label === undefined ? '' : listLabel(unnamed(item), source)
  const said = ownLabel(unnamed(item), source) !== undefined
  const values = said ? '' : Object.values(item.args ?? {}).join(', ')

  return [own, values].filter(Boolean).join(' · ')
}

/**
 * A row of the list.
 *
 * @param item its action
 * @returns it, with its words
 */
function rowOf(item: ActionItem): ActionItem & { name: string, detail: string } {
  return { ...item, name: listLabel(item, source), detail: detailOf(item) }
}

const rows = computed(() => layout.groups.value.map(group => ({
  id: group.id,
  title: group.title ?? t(`flight.actions.${group.id}`),
  items: group.items.map(rowOf),
})))
const places = computed(() => rows.value.map(group => ({ value: group.id, label: group.title })))

/**
 * How many actions a group has.
 *
 * @param id the group
 * @returns them
 */
const groupItems = (id: string): number => rows.value.find(group => group.id === id)?.items.length ?? 0

/**
 * A group's name was changed.
 *
 * @param group the group
 * @param event the field's change
 */
function rename(group: string, event: Event): void {
  void run('actions.group.rename', { group, title: (event.target as HTMLInputElement).value })
}

/**
 * Puts a group at another place.
 *
 * @param group the group
 * @param to its place
 */
function moveGroup(group: string, to: number): void {
  void run('actions.group.move', { group, to })
}

/**
 * Puts an action at another place.
 *
 * @param group its group
 * @param at its place
 * @param to the group it goes to
 * @param toAt its place there
 */
function move(group: string, at: number, to: string, toAt: number): void {
  void run('actions.move', { group, at, to, toAt })
}

/**
 * An action was chosen to be added: its name and values are asked for.
 *
 * @param action it
 * @param action.command its command
 * @param action.args the arguments of its row
 */
function picked(action: { command: string, args: Args }): void {
  const args = Object.keys(action.args).length === 0 ? {} : { args: action.args }
  editing.value = { group: layout.choosing.value!, at: null, item: { command: action.command, ...args } }
  layout.choosing.value = null
}

/**
 * An action is to be changed.
 *
 * @param group its group
 * @param at its place
 */
function change(group: string, at: number): void {
  const item = layout.groups.value.find(one => one.id === group)?.items[at]
  editing.value = item === undefined ? null : { group, at, item }
}

/**
 * The action was given its name and values.
 *
 * @param action it
 * @param action.command its command
 * @param action.args its fixed arguments
 * @param action.label its button's name
 */
function save({ command, args, label }: { command: string, args: Args, label: string }): void {
  const { group, at } = editing.value!
  const item = { group, command, args: JSON.stringify(args), label }
  void run(at === null ? 'actions.add' : 'actions.change', at === null ? item : { ...item, at })
  editing.value = null
}
</script>

<style lang="postcss" scoped>
.actions-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  max-width: 900px;
  padding: var(--space-4) var(--space-6);
}

.title {
  margin: 0;
  font-size: var(--font-size-lg);
  font-weight: 600;
}

.words {
  margin: 0;
  color: var(--color-text-muted);
}

.row,
.head,
.items li {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  align-items: center;
}

.group {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
}

.items {
  display: grid;
  gap: var(--space-1);
  padding: 0;
  margin: 0;
  list-style: none;
}

.name {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 12rem;
}

.name .words {
  font-size: var(--font-size-sm);
}
</style>
