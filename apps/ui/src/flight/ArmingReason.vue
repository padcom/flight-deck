<template>
  <li class="reason" :data-reason="rule?.id ?? 'other'">
    <p v-if="rule" class="why">{{ t(`flight.arming.why.${rule.id}`) }}</p>
    <p class="said" :class="{ only: !rule }">{{ text }}</p>
    <div v-if="rule?.page || rule?.command || names.length > 0" class="buttons">
      <CommandButton
        v-if="rule?.page" command="arming.fix" :args="{ page: rule.page, reason: text }"
        :label="t('flight.arming.open', { page: t(titleKey(rule.page)) })" icon-position="none"
      />
      <CommandButton v-if="rule?.command" :command="rule.command" icon-position="none" />
      <CommandButton
        v-for="name in names" :key="name" command="params.select" :args="{ name }" :label="name" icon-position="none"
      />
    </div>
  </li>
</template>

<script setup lang="ts">
// A reason why the vehicle does not arm: what it means, the vehicle's own words, and what puts it right.
import { CommandButton } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import { titleKey } from '../config/pages'
import { namesIn, ruleOf } from './armingRules'

const props = defineProps<{
  /** The vehicle's words. */
  text: string
}>()

const { t } = useI18n()
const params = useParams()
const rule = computed(() => ruleOf(props.text))
const names = computed(() => namesIn(props.text).filter(name => params.has(name)))
</script>

<style lang="postcss" scoped>
.reason {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3) 0;
  border-bottom: 1px solid var(--color-border);
}

.why,
.said {
  margin: 0;
}

.said {
  font-family: var(--font-mono);
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

.said.only {
  color: var(--color-text);
}

.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
</style>
