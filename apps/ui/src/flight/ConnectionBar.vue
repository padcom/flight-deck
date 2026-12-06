<template>
  <header class="connection-bar">
    <nav class="screens" :aria-label="t('app.screens')">
      <CommandButton command="nav.flight" look="plain" icon-position="left" />
      <CommandButton command="nav.setup" look="plain" icon-position="left" />
      <CommandButton command="nav.config" look="plain" icon-position="left" />
    </nav>
    <span class="link" :class="link.kind" data-testid="link-state" role="status">{{ t(linkKey(link), linkParams(link)) }}</span>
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
// The bar above every screen: the screens (commands), how the link is, the buttons that connect and disconnect (commands), the
// palette's button, and which backend this window talks to.
import type { AppInfo } from '@flight-deck/contract'
import { CommandButton } from '@flight-deck/ui-commands'
import { useI18n } from 'vue-i18n'
import { useVehicle } from '../backend/vehicle'
import { linkKey, linkParams } from './model'

defineProps<{
  /** The backend's own words about itself. */
  info: AppInfo
}>()

const { t } = useI18n()
const { link } = useVehicle()
</script>

<style lang="postcss" scoped>
.connection-bar {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3) var(--space-4);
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
