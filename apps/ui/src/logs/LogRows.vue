<template>
  <div class="log-rows">
    <div class="bar">
      <Select v-model="name" :options="names" :aria-label="t('logs.table')" data-testid="log-table" />
      <Button :disabled="from === 0" @click="from = Math.max(0, from - PAGE)">{{ t('logs.before') }}</Button>
      <span>{{ t('logs.rows', { from: from + 1, to: from + rows.length, count }) }}</span>
      <Button :disabled="from + PAGE >= count" @click="from += PAGE">{{ t('logs.after') }}</Button>
      <CommandButton v-if="!all" command="log.csv" :args="{ table: name }" icon-position="none" />
    </div>
    <DataTable :rows="rows" :columns="columns" :row-key="row => row.key" :label="name" class="table" />
  </div>
</template>

<script setup lang="ts">
// The messages of a log, a table at a time.
import { ALL_TABLES, type LogTableInfo } from '@flight-deck/contract'
import { Button, type Column, DataTable, Select } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'

/** A row. */
interface Row {
  key: number
  cells: string[]
}

const props = defineProps<{
  /** The tables. */
  tables: readonly LogTableInfo[]
}>()

/** How many rows at a time. */
const PAGE = 1000

const { t } = useI18n()
const { logs } = useTools()
const name = ref('')
const from = ref(0)
const rows = shallowRef<Row[]>([])
const names = computed(() => [
  ...props.tables.map(table => ({ value: table.name, label: table.name })), { value: ALL_TABLES, label: t('logs.allTables') },
])
const table = computed(() => props.tables.find(one => one.name === name.value))
const all = computed(() => name.value === ALL_TABLES)
const count = computed(() => (all.value
  ? props.tables.reduce((sum, one) => sum + one.count, 0)
  : table.value?.count ?? 0))
const heads = computed(() => (all.value
  ? [t('logs.table'), t('logs.values')]
  : (table.value?.fields ?? []).map(field => field.name)))
const columns = computed((): Column<Row>[] => ['s', ...heads.value].map((header, i) => ({
  id: header, header, width: all.value && i === 2 ? 900 : 110, value: row => row.cells[i] ?? '',
})))

/** Reads the rows shown. */
async function read(): Promise<void> {
  const asked = `${name.value} ${from.value}`
  const found = await logs.rows(name.value, from.value, PAGE)

  if (asked === `${name.value} ${from.value}`) {
    rows.value = found.map((cells, i) => ({ key: from.value + i, cells }))
  }
}

watch(() => props.tables, tables => {
  name.value = tables[0]?.name ?? ''
}, { immediate: true })
watch(name, () => {
  from.value = 0
})
watch([name, from, () => props.tables], read, { immediate: true })
</script>

<style lang="postcss" scoped>
.log-rows {
  display: grid;
  grid-template-rows: auto 1fr;
  gap: var(--space-2);
  height: 100%;
  min-height: 0;
}

.bar {
  display: flex;
  gap: var(--space-2);
  align-items: center;
}

.table {
  min-height: 0;
}
</style>
