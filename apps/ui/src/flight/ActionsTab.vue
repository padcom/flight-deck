<template>
  <div class="actions-tab">
    <section v-for="group in shown" :key="group.id" class="group" :data-action-group="group.id">
      <h3 class="group-title">{{ group.title }}</h3>
      <div class="buttons">
        <template v-for="item in group.items" :key="item.key">
          <span v-if="item.chooser" class="chooser">
            <Select v-model="chosen" :options="modes" :aria-label="t('cmd.vehicle.modeArg')" data-testid="mode-select" />
            <CommandButton
              command="vehicle.mode" :args="{ mode: Number(chosen) }" :label="item.label"
              icon-position="none"
            />
          </span>
          <CommandButton
            v-else
            :command="item.command"
            :args="item.args ?? {}"
            :label="item.label"
            :look="ARMING.includes(item.command) ? 'flight' : 'default'"
            icon-position="none"
          />
        </template>
      </div>
    </section>
    <p v-if="shown.length === 0" class="empty">{{ t('flight.actionsLayout.empty') }}</p>
  </div>
</template>

<script setup lang="ts">
// The Actions view: the groups of buttons the user chose (Mission Planner's at first), each button a command (it says why it
// can't run, and runs through `invoke`, with its confirmation). A flight mode's button is for the vehicles whose mode it is;
// `vehicle.mode` without a mode is the chooser of all the vehicle's modes. A group with nothing for this vehicle is not shown.
import { CommandButton, useCommands } from '@flight-deck/ui-commands'
import { useI18n } from 'vue-i18n'
import { Select } from '@flight-deck/design'
import { computed, ref } from 'vue'
import { useVehicle } from '../backend/vehicle'
import { modesOf } from '../commands/vehicle'
import { buttonLabel, isChooser, isForVehicle } from './actionLabels'
import { type ActionItem, useActionsLayout } from './actionsLayout'

/** The commands whose buttons have the look of arming. */
const ARMING = ['vehicle.arm', 'vehicle.disarm']
const { t } = useI18n()
const host = useCommands()
const { groups } = useActionsLayout()
const source = { vehicle: useVehicle(), say: t, context: host.context(), find: (id: string) => host.registry.get(id) }
const modes = computed(() => modesOf(source)
  .map(({ value, label }) => ({ value: String(value), label })))
const chosen = ref('0')

/**
 * A button of the view.
 *
 * @param item its action
 * @param at its place in its group
 * @returns what it is drawn with
 */
function buttonOf(item: ActionItem, at: number): ActionItem & { key: string, chooser: boolean, label: string } {
  const chooser = isChooser(item)

  return {
    ...item, key: `${at}:${item.command}`, chooser,
    label: chooser ? item.label ?? t('flight.actions.setMode') : buttonLabel(item, source),
  }
}

/**
 * Whether an action is for the vehicle there is.
 *
 * @param item the action
 * @returns true when it is
 */
const forVehicle = (item: ActionItem): boolean => isForVehicle(item, source)

const shown = computed(() => groups.value.map(group => ({
  id: group.id,
  title: group.title ?? t(`flight.actions.${group.id}`),
  items: group.items.filter(forVehicle).map(buttonOf),
})).filter(group => group.items.length > 0))
</script>

<style lang="postcss" scoped>
.actions-tab {
  display: grid;
  gap: var(--space-5);
  padding: var(--space-4);
}

.group {
  display: grid;
  gap: var(--space-2);
}

.group-title {
  margin: 0;
  font-size: var(--font-size-section);
  font-weight: 600;
  color: var(--color-text-muted);
  text-transform: uppercase;
  letter-spacing: var(--letter-spacing-section);
}

.buttons,
.chooser {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.empty {
  margin: 0;
  color: var(--color-text-muted);
}
</style>
