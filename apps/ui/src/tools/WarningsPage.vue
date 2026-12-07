<template>
  <ToolPage :title="t('tools.tab.warnings')" screen="Warnings">
    <p class="note">{{ t('warnings.help') }}</p>
    <div class="actions"><CommandButton command="warning.add.ask" look="primary" icon-position="none" /></div>
    <ul class="list">
      <li v-for="(one, i) in warnings" :key="i">
        <span>{{ t('warnings.rule', { name: nameOf(one.field), side: t(`warnings.${one.side}`), limit: one.limit }) }}</span>
        <strong>{{ one.text }}</strong>
        <CommandButton command="warning.remove" :args="{ index: i }" icon-position="none" />
      </li>
    </ul>
  </ToolPage>
</template>

<script setup lang="ts">
// The user's own warnings.
import { CommandButton } from '@flight-deck/ui-commands'
import { useI18n } from 'vue-i18n'
import ToolPage from '../config/ToolPage.vue'
import { QUICK_FIELDS } from '../flight/fields'
import { useWarnings } from '../flight/warnings'

const { t } = useI18n()
const warnings = useWarnings()

/**
 * What a value is called.
 *
 * @param id the value
 * @returns its name
 */
function nameOf(id: string): string {
  const field = QUICK_FIELDS.find(one => one.id === id)

  return field === undefined ? id : t(field.labelKey, { number: field.number })
}
</script>

<style lang="postcss" scoped>
.list {
  padding: 0;
  list-style: none;
}

.list li {
  display: flex;
  gap: var(--space-4);
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid var(--color-border);
}
</style>
