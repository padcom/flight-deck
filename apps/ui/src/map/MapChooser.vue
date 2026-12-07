<template>
  <div class="chooser">
    <Select
      :model-value="provider.id" :options="maps" :aria-label="t('cmd.map.use')" data-testid="map-chooser"
      @update:model-value="use"
    />
  </div>
</template>

<script setup lang="ts">
// The choice of the map, on the map: those that can be shown.
import { Select } from '@flight-deck/design'
import { useCommandRunner } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { usePreferences } from '../preferences'
import { PROVIDERS } from './providers'

const { t } = useI18n()
const run = useCommandRunner()
const { settings } = usePreferences()
const usable = computed(() => PROVIDERS.filter(({ id, needs }) => (
  id === settings.mapSource.value || needs === undefined || settings[needs].value.trim() !== ''
)))
const provider = computed(() => PROVIDERS.find(({ id }) => id === settings.mapSource.value) ?? PROVIDERS[0]!)
const maps = computed(() => usable.value.map(({ id }) => ({ value: id, label: t(`planner.map.${id}`) })))

/**
 * Shows another map.
 *
 * @param id the map
 */
function use(id: string): void {
  void run('map.use', { map: id })
}
</script>

<style lang="postcss" scoped>
.chooser {
  position: absolute;
  bottom: var(--space-4);
  left: var(--space-4);
  width: 220px;

  &.top {
    inset: var(--space-4) var(--space-4) auto auto;
  }
}
</style>
