<template>
  <div class="slots" data-testid="osd-slots">
    <p class="note">{{ t('osd.slots.help') }}</p>
    <CommandButton command="osd.read" :args="{ screen }" icon-position="none" />
    <table v-if="rows.length > 0">
      <thead>
        <tr>
          <th v-for="column in COLUMNS" :key="column" scope="col">{{ t(`osd.slots.${column}`) }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.index" :data-slot="row.index">
          <th scope="row">{{ row.index }}</th>
          <td>
            <TextInput
              :model-value="row.name" list="osd-slot-names" mono :aria-label="t('osd.slots.name')"
              @update:model-value="name => edit(row, { name: name.toUpperCase() })"
            />
          </td>
          <td>
            <Select
              :model-value="String(row.type)" :options="types" :aria-label="t('osd.slots.type')"
              @update:model-value="type => edit(row, { type: Number(type) })"
            />
          </td>
          <td v-for="field in NUMBERS" :key="field">
            <NumberInput
              :model-value="row[field]" :aria-label="t(`osd.slots.${field}`)" :disabled="row.type !== 0"
              @update:model-value="value => edit(row, { [field]: value ?? 0 })"
            />
          </td>
          <td><CommandButton command="osd.set" :args="{ screen, ...row }" icon-position="none" /></td>
        </tr>
      </tbody>
    </table>
    <datalist id="osd-slot-names">
      <option v-for="name in names" :key="name" :value="name" />
    </datalist>
  </div>
</template>

<script setup lang="ts">
// The OSD's screens of parameters (5 and 6), which the sticks change in flight: which each row has, and how far it goes.
import type { OsdSlot } from '@flight-deck/contract'
import { NumberInput, Select, TextInput } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import { useTools } from '../backend/tools'

const props = defineProps<{
  /** The screen. */
  screen: number
}>()

const COLUMNS = ['row', 'name', 'type', 'min', 'max', 'increment', 'set'] as const
const NUMBERS = ['min', 'max', 'increment'] as const

const { t } = useI18n()
const params = useParams()
const { osd } = useTools()
const names = computed(() => [...params.values.value.keys()].sort())
const types = Array.from({ length: 8 }, (_, i) => ({ value: String(i), label: t(`osd.slots.types.${i}`) }))

/** What was changed and not set, by row. */
const edits = ref<Record<number, Partial<OsdSlot>>>({})
const read = computed(() => osd.slots.value[props.screen] ?? [])
const rows = computed(() => read.value.map(slot => ({ ...slot, ...edits.value[slot.index] })))

watch(read, () => {
  edits.value = {}
})

/**
 * Changes a row.
 *
 * @param row the row
 * @param change what changes
 */
function edit(row: OsdSlot, change: Partial<OsdSlot>): void {
  edits.value = { ...edits.value, [row.index]: { ...edits.value[row.index], ...change } }
}
</script>

<style lang="postcss" scoped>
.slots {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  align-items: flex-start;
}

.note {
  margin: 0;
  color: var(--color-text-muted);
}

th,
td {
  padding: var(--space-1) var(--space-2) var(--space-1) 0;
  font-weight: 500;
  text-align: left;
}
</style>
