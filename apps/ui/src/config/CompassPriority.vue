<template>
  <table class="priority" data-testid="compass-priority">
    <tbody>
      <tr v-for="(row, i) in list.rows" :key="row.id" :data-device="row.id">
        <th scope="row">{{ i < list.placed ? t('setup.compass.place', { n: i + 1 }) : t('setup.compass.unplaced') }}</th>
        <td>{{ row.device }}</td>
        <td>{{ t('setup.compass.on', { bus: row.busType, n: row.bus, address: row.address }) }}</td>
        <td :class="{ missing: !row.found }">{{ row.found ? '' : t('setup.compass.missing') }}</td>
        <td class="moves">
          <CommandButton
            v-for="move in movesOf(i)" :key="move.label" command="compass.place" :args="{ id: row.id, to: move.to }"
            :label="t(`setup.compass.move.${move.label}`)" icon-position="none"
          />
        </td>
      </tr>
    </tbody>
  </table>
</template>

<script setup lang="ts">
// The order the compasses are used in: each can be moved up and down, or taken out. What it makes are drafts.
import { CommandButton } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import { PRIORITIES, priorityRows } from './compassPriority'

const { t } = useI18n()
const params = useParams()
const list = computed(() => priorityRows(name => params.facts(name).draft ?? params.facts(name).vehicle))

/**
 * Where a compass can be moved to.
 *
 * @param i its place now
 * @returns the moves
 */
function movesOf(i: number): { label: string, to: number }[] {
  const { placed } = list.value
  const moves = [
    { label: 'up', to: i - 1, can: i > 0 && i < placed },
    { label: 'down', to: i + 1, can: i < placed - 1 },
    { label: 'out', to: -1, can: i < placed },
    { label: 'add', to: placed, can: i >= placed && placed < PRIORITIES.length },
  ]

  return moves.filter(({ can }) => can)
}
</script>

<style lang="postcss" scoped>
.priority {
  align-self: flex-start;
  border-collapse: collapse;
}

.priority th,
.priority td {
  padding: var(--space-1) var(--space-3) var(--space-1) 0;
  font-weight: 400;
  text-align: left;
}

.moves {
  display: flex;
  gap: var(--space-2);
}

.moves :deep(.kit-button) {
  min-height: 28px;
  padding-block: 0;
  font-size: var(--font-size-sm);
}

.missing {
  color: var(--color-error);
}
</style>
