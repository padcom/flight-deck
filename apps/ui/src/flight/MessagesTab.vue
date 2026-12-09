<template>
  <p v-if="rows.length === 0" class="empty">{{ t('flight.messages.empty') }}</p>
  <ol v-else class="messages" data-testid="messages" :aria-label="t('flight.tabs.messages')">
    <li v-for="row in rows" :key="row.key" class="message">
      <time class="time" :datetime="row.iso">{{ row.time }}</time>
      <Badge :tone="row.tone" class="severity" :title="t(row.severityKey)">
        <Icon :name="ICON_OF[row.tone]" :label="t(row.severityKey)" />
      </Badge>
      <span class="text">{{ row.text }}</span>
    </li>
  </ol>
</template>

<script setup lang="ts">
// The Messages view: what the vehicle said (STATUSTEXT), the newest first, each with its time and its severity as an icon (its
// colour and shape; its name in words for a screen reader, and when the pointer is on it).
import { Badge, Icon, type IconName } from '@flight-deck/design'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useVehicle } from '../backend/vehicle'
import { usePreferences } from '../preferences'
import { type SeverityLook, severityOf } from './model'

/** The icon of each tone of severity. */
const ICON_OF: Record<SeverityLook['tone'], IconName> = { error: 'error', warn: 'warning', info: 'info', neutral: 'info' }
const { t } = useI18n()
const { messages } = useVehicle()
const { settings } = usePreferences()

/**
 * The time of day of a moment, to the second.
 *
 * @param at the moment (ms since 1970)
 * @returns `HH:MM:SS`
 */
function timeOf(at: number): string {
  const date = new Date(at)

  return [date.getHours(), date.getMinutes(), date.getSeconds()].map(n => String(n).padStart(2, '0')).join(':')
}

const rows = computed(() => messages.value.filter(m => m.severity <= settings.severity.value).map((m, index) => {
  const look = severityOf(m.severity)

  return {
    key: `${m.at}-${index}`, iso: new Date(m.at).toISOString(), time: timeOf(m.at),
    severityKey: look.key, tone: look.tone, text: m.text,
  }
}).toReversed())
</script>

<style lang="postcss" scoped>
.empty {
  margin: 0;
  padding: var(--space-4);
  color: var(--color-text-muted);
}

.messages {
  margin: 0;
  padding: var(--space-2) var(--space-4);
  list-style: none;
}

.message {
  display: grid;
  grid-template-columns: auto auto 1fr;
  gap: var(--space-3);
  align-items: baseline;
  padding: var(--space-2) 0;
  border-bottom: 1px solid var(--color-border);
}

.severity {
  display: inline-flex;
  align-self: start;
  padding: 3px;
  font-size: 1rem;
}

.time,
.text {
  font-family: var(--font-mono);
}

.time {
  color: var(--color-text-muted);
}
</style>
