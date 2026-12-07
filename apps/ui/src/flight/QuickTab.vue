<template>
  <ContextMenu :label="t('flight.quick.menu')" :items="menu" @select="chosen">
    <div class="quick" data-testid="quick" :style="{ '--columns': layout.columns, '--rows': layout.rows }">
      <button
        v-for="(cell, i) in shown"
        :key="i"
        type="button"
        class="quick-cell"
        :data-quick="cell.id"
        :title="t('flight.quick.help')"
        :style="{ '--chars': cell.text.length }"
        @click="onClick($event, i)"
        @dblclick="choose(i)"
        @contextmenu="at = i"
        @focus="at = i"
      >
        <span class="label">{{ cell.label }}</span>
        <span class="box"><span class="value">{{ cell.text }}</span></span>
      </button>
    </div>
  </ContextMenu>
  <QuickPicker
    v-if="choosing !== null && cells[choosing]"
    :current="cells[choosing]!.id"
    @choose="pick"
    @close="choosing = null"
  />
</template>

<script setup lang="ts">
// The Quick view, as Mission Planner has it: a grid of values in figures as large as their cells allow, each in a colour of its
// own. A double click (or Enter) chooses what a cell shows; the menu of the right button sets how many cells there are.
import { ContextMenu } from '@flight-deck/design'
import { useCommands } from '@flight-deck/ui-commands'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useVehicle } from '../backend/vehicle'
import QuickPicker from './QuickPicker.vue'
import { fieldText } from './fields'
import { usePreferences } from '../preferences'
import { labelled } from '../units'
import { useQuick } from './quick'

const { t } = useI18n()
const { registry } = useCommands()
const { state } = useVehicle()
const { units } = usePreferences()
const { layout, cells, choosing } = useQuick()
/** The cell the menu is for. */
const at = ref(0)
const menu = computed(() => ['choose', 'size', 'reset'].map(id => ({ id, label: t(`flight.quick.${id}`) })))
const shown = computed(() => cells.value.map(field => {
  const { label, factor } = labelled(t(field.labelKey, { number: field.number }), units.value, field.id)

  return { id: field.id, label, text: fieldText(field, state.value, factor) }
}))

/**
 * Asks what a cell is to show.
 *
 * @param cell the cell
 */
function choose(cell: number): void {
  void registry.invoke('quick.choose', { cell })
}

/**
 * A cell was pressed: with a key it is a choice; with the mouse one press is not (two are).
 *
 * @param event the press
 * @param cell the cell
 */
function onClick(event: MouseEvent, cell: number): void {
  if (event.detail === 0) {
    choose(cell)
  }
}

/** What each item of the menu does. */
const MENU: Record<string, () => unknown> = {
  choose: () => choose(at.value),
  size: () => registry.invoke('quick.size.ask'),
  reset: () => registry.invoke('quick.reset'),
}

/**
 * An item of the menu was chosen.
 *
 * @param id the item
 */
function chosen(id: string): void {
  void MENU[id]?.()
}

/**
 * A value was chosen for the cell.
 *
 * @param field the value
 */
function pick(field: string): void {
  void registry.invoke('quick.set', { cell: choosing.value ?? 0, field })
  choosing.value = null
}
</script>

<style lang="postcss" scoped>
.quick {
  box-sizing: border-box;
  display: grid;
  grid-template-rows: repeat(var(--rows), minmax(3.5rem, 1fr));
  grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
  min-height: 100%;
  padding: var(--space-2);
}

.quick-cell {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: var(--space-1) var(--space-2);
  font: inherit;
  color: #d197f8;
  text-align: center;
  cursor: default;
  background: none;
  border: 0;
  border-radius: var(--radius-sm);
}

/* Mission Planner's colours, one after the other. */
.quick-cell:nth-child(6n + 2) { color: #fe842e; }
.quick-cell:nth-child(6n + 3) { color: #fe6c88; }
.quick-cell:nth-child(6n + 4) { color: #fffc00; }
.quick-cell:nth-child(6n + 5) { color: #00ff53; }
.quick-cell:nth-child(6n + 6) { color: #00fffc; }

.quick-cell:hover {
  background: var(--color-surface-raised);
}

.quick-cell:focus-visible {
  outline: 2px solid var(--color-accent);
  outline-offset: -2px;
}

.label {
  overflow: hidden;
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* The figures fill the box: as high as it is, or as wide (a figure of the mono face is 0.6 of its size wide). */
.box {
  container-type: size;
  display: grid;
  flex: 1;
  place-items: center;
  min-height: 0;
}

.value {
  font-family: var(--font-mono);
  font-size: min(80cqh, calc(95cqw / (var(--chars) * 0.6)), 6rem);
  font-variant-numeric: tabular-nums;
  line-height: 1;
  white-space: nowrap;
}
</style>
