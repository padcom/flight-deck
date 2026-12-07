<template>
  <p v-if="rows.length === 0" class="note" data-testid="can-gps-none">{{ t('setup.canGps.none') }}</p>
  <table v-else data-testid="can-gps">
    <thead>
      <tr><th v-for="head in HEADS" :key="head" scope="col">{{ t(`setup.canGps.${head}`) }}</th><th /></tr>
    </thead>
    <tbody>
      <tr v-for="row in rows" :key="row.node" :data-node="row.node">
        <th scope="row">{{ row.node }}</th>
        <td>{{ row.found ?? '–' }}</td>
        <td>{{ row.place ?? '–' }}</td>
        <td class="buttons">
          <Button v-for="n in [1, 2]" :key="n" :data-place="n" :disabled="row.place === n" @click="place(n, row.node)">
            {{ t('setup.canGps.make', { n }) }}
          </Button>
        </td>
      </tr>
    </tbody>
  </table>
</template>

<script setup lang="ts">
// The GPS receivers on the CAN bus, and which is to be the first and which the second (as drafts).
import { shownValue } from '@flight-deck/param-metadata'
import { Button } from '@flight-deck/design'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import { canGpses } from './canGps'

const HEADS = ['node', 'found', 'place'] as const

const { t } = useI18n()
const params = useParams()
const rows = computed(() => canGpses(name => shownValue(params.facts(name)) ?? undefined))

/**
 * Gives a receiver a place; one that had the other place has it no more.
 *
 * @param n the place
 * @param node the receiver's node
 */
function place(n: number, node: number): void {
  const other = `GPS${3 - n}_CAN_OVRIDE`
  params.draft(`GPS${n}_CAN_OVRIDE`, node)

  if (shownValue(params.facts(other)) === node) {
    params.draft(other, 0)
  }
}
</script>

<style lang="postcss" scoped>
table {
  width: max-content;
  border-collapse: collapse;
}

th,
td {
  padding: var(--space-1) var(--space-3);
  text-align: left;
}

.buttons {
  display: flex;
  gap: var(--space-2);
}

.note {
  margin: 0;
  color: var(--color-text-muted);
}
</style>
