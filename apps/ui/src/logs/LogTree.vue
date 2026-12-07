<template>
  <div class="log-tree">
    <TextInput v-model="query" :placeholder="t('logs.search')" :aria-label="t('logs.search')" />
    <div class="tables">
      <details v-for="table in found" :key="table.name" :open="query.trim() !== ''" :data-log-table="table.name">
        <summary :title="wordsOf(table.name)?.about">{{ table.name }} <span class="count">{{ table.count }}</span></summary>
        <p v-if="wordsOf(table.name)" class="about">{{ wordsOf(table.name)!.about }}</p>
        <label
          v-for="field in table.fields" :key="field.name" class="field"
          :title="wordsOf(table.name)?.fields[field.name]"
        >
          <input
            type="checkbox" :checked="plotted.has(`${table.name}.${field.name}`)" :data-log-field="`${table.name}.${field.name}`"
            @change="toggle(`${table.name}.${field.name}`)"
          >
          <span>{{ field.name }}</span><span class="count">{{ field.unit }}</span>
          <span class="count what">{{ wordsOf(table.name)?.fields[field.name] }}</span>
        </label>
      </details>
    </div>
  </div>
</template>

<script setup lang="ts">
// The tables of a log and their fields, each to be ticked to graph it.
import type { LogTableInfo, LogWords } from '@flight-deck/contract'
import { TextInput } from '@flight-deck/design'
import { useCommandRunner } from '@flight-deck/ui-commands'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps<{
  /** The tables. */
  tables: readonly LogTableInfo[]
  /** The expressions that are graphed. */
  expressions: readonly string[]
  /** What the fields mean. */
  words: LogWords
}>()

const { t } = useI18n()
const run = useCommandRunner()
const query = ref('')
const plotted = computed(() => new Set(props.expressions))
/**
 * A table with the fields that are numbers and wanted.
 *
 * @param table the table
 * @param wanted what their names must have in them
 * @returns the table
 */
function narrowed(table: LogTableInfo, wanted: string): LogTableInfo {
  return {
    ...table, fields: table.fields.filter(field => !field.text && `${table.name}.${field.name}`.toLowerCase().includes(wanted)),
  }
}

const found = computed(() => {
  const wanted = query.value.trim().toLowerCase()

  return props.tables.map(table => narrowed(table, wanted)).filter(table => table.fields.length > 0)
})

/**
 * What a table's fields mean.
 *
 * @param table the table's name
 * @returns it, when it is known
 */
function wordsOf(table: string): LogWords[string] | undefined {
  return props.words[table.replace(/\[\d+\]$/u, '')]
}

/**
 * Graphs a field, or takes its graph away.
 *
 * @param expression the field
 */
function toggle(expression: string): void {
  void run(plotted.value.has(expression) ? 'log.unplot' : 'log.plot', { expression })
}
</script>

<style lang="postcss" scoped>
.log-tree {
  display: grid;
  grid-template-rows: auto 1fr;
  gap: var(--space-2);
  min-height: 0;
  padding: var(--space-2);
}

.tables {
  overflow: auto;
}

summary {
  padding: var(--space-1) 0;
  cursor: pointer;
}

.about {
  margin: 0 var(--space-4);
  color: var(--color-text-muted);
}

.what {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.field {
  display: flex;
  gap: var(--space-2);
  padding: var(--space-1) var(--space-4);
}

.count {
  color: var(--color-text-muted);
}
</style>
