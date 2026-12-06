<template>
  <section class="table-page" :aria-label="title" :data-screen="TABLES[table].screen">
    <header class="head">
      <h2 class="title">{{ title }}</h2>
      <CommandButton command="params.write" look="primary" icon-position="left" />
    </header>
    <ParamTable :name="table" />
  </section>
</template>

<script setup lang="ts">
// A Setup page that is a table of parameters: Mission Planner's Servo Output and Serial Ports.
import { CommandButton } from '@flight-deck/ui-commands'
import ParamTable from './ParamTable.vue'
import { TABLES, type TableName } from './paramTables'

defineProps<{
  /** Its title. */
  title: string
  /** Which table. */
  table: TableName
}>()
</script>

<style lang="postcss" scoped>
.table-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-height: 0;
  padding: var(--space-4) var(--space-6);
  overflow: auto;
}

.head {
  display: flex;
  gap: var(--space-4);
  align-items: center;
  justify-content: space-between;
}

.title {
  margin: 0;
  font-size: var(--font-size-lg);
  font-weight: 600;
}
</style>
