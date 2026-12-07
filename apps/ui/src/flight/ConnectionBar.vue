<template>
  <header class="connection-bar">
    <nav class="screens" :aria-label="t('app.screens')">
      <CommandButton command="nav.flight" look="plain" icon-position="left" />
      <CommandButton command="nav.plan" look="plain" icon-position="left" />
      <CommandButton command="nav.setup" look="plain" icon-position="left" />
      <CommandButton command="nav.config" look="plain" icon-position="left" />
      <CommandButton command="nav.tools" look="plain" icon-position="left" />
      <CommandButton command="nav.logs" look="plain" icon-position="left" />
    </nav>
    <span class="link" :class="link.kind" data-testid="link-state" role="status">{{ t(linkKey(link), linkParams(link)) }}</span>
    <label v-if="vehicles.length > 1" class="vehicles">
      <span class="vehicles-label">{{ t('flight.vehicles.label') }}</span>
      <Select
        data-testid="vehicle-select"
        :model-value="String(selected ?? '')"
        :options="choices"
        @update:model-value="value => run('vehicle.select', { system: Number(value) }, 'control')"
      />
    </label>
    <div class="actions">
      <CommandButton command="link.connect-sim" look="primary" icon-position="left" />
      <CommandButton command="link.connect.ask" icon-position="left" />
      <CommandButton command="link.disconnect" icon-position="left" />
      <CommandButton command="app.palette" icon-position="left" />
    </div>
    <span class="backend" data-testid="backend-info">
      {{ t('app.backend', { version: info.version, platform: info.platform, arch: info.arch }) }}
    </span>
  </header>
</template>

<script setup lang="ts">
// The bar above every screen: the screens (commands), how the link is, the vehicle the requests act on when more than one is
// heard (choosing one runs `vehicle.select`), the buttons that connect and disconnect (commands), the palette's button, and
// which backend this window talks to.
import type { AppInfo } from '@flight-deck/contract'
import { Select } from '@flight-deck/design'
import { CommandButton, useCommandRunner } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useVehicle } from '../backend/vehicle'
import { linkKey, linkParams, vehicleChoice } from './model'

defineProps<{
  /** The backend's own words about itself. */
  info: AppInfo
}>()

const { t } = useI18n()
const { link, vehicles, selected } = useVehicle()
const run = useCommandRunner()
const choices = computed(() => vehicles.value.map(v => {
  const { key, params } = vehicleChoice(v)

  return { value: String(v.system), label: t(key, params) }
}))
</script>

<style lang="postcss" scoped>
.connection-bar {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-3);
  align-items: center;
  padding: var(--space-2) var(--space-4);
  background: var(--color-surface);
  border-bottom: 1px solid var(--color-border);
}

.link {
  font-weight: 600;
}

.link.connected {
  color: var(--color-ok);
}

.link.failed {
  color: var(--color-error);
}

.link.lost {
  color: var(--color-warn);
}

.screens {
  display: flex;
  gap: var(--space-1);
}

.screens :deep(button) {
  display: inline-flex;
  gap: var(--space-2);
  align-items: center;
  min-height: var(--control-height);
  padding: 0 var(--space-2);
  font: inherit;
  font-weight: 500;
  color: var(--color-text);
  cursor: pointer;
  background: none;
  border: 0;
  border-radius: var(--radius-md);
}

.screens :deep(button:hover) {
  background: var(--color-surface-raised);
}

.screens :deep(button[aria-current='page']) {
  font-weight: 600;
  color: var(--color-accent);
  background: var(--color-accent-soft);
}

.vehicles {
  display: flex;
  gap: var(--space-2);
  align-items: center;
}

.vehicles-label {
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.backend {
  margin-left: auto;
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}
</style>
