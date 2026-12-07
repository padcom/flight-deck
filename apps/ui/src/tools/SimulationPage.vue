<template>
  <ToolPage :title="t('tools.tab.simulation')" screen="Simulation">
    <p class="note">{{ t('sitl.own') }}</p>
    <div class="actions">
      <CommandButton command="link.connect-sim" look="primary" icon-position="none" />
      <CommandButton v-for="vehicles in [2, 4]" :key="vehicles"
        command="link.connect" :args="{ kind: 'sim', vehicles }" icon-position="none">
        {{ t('sitl.many', { count: vehicles }) }}
      </CommandButton>
    </div>
    <p class="note">{{ t('sitl.help') }}</p>
    <label v-for="name in TEXTS" :key="name" class="field">
      <span>{{ t(`sitl.${name}`) }}</span>
      <TextInput :model-value="form[name]" :data-sitl="name" @update:model-value="value => edit({ [name]: value })" />
    </label>
    <label v-for="name in NUMBERS" :key="name" class="field">
      <span>{{ t(`sitl.${name}`) }}</span>
      <NumberInput :model-value="form[name]" :data-sitl="name" @update:model-value="value => edit({ [name]: value ?? 0 })" />
    </label>
    <div class="actions">
      <CommandButton command="sitl.start" look="primary" icon-position="none" />
      <CommandButton command="sitl.stop" icon-position="none" />
    </div>
    <pre v-if="state.lines.length > 0" class="lines" data-testid="sitl-lines">{{ state.lines.join('\n') }}</pre>
  </ToolPage>
</template>

<script setup lang="ts">
// Mission Planner's Simulation: Flight Deck's own simulator, and ArduPilot's.
import type { SitlSetup } from '@flight-deck/contract'
import { NumberInput, TextInput } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'
import ToolPage from '../config/ToolPage.vue'

const TEXTS = ['program', 'model', 'defaults'] as const
const NUMBERS = ['lat', 'lon', 'alt', 'speedup'] as const

const { t } = useI18n()
const { sitl: state, sitlForm: form } = useTools().link

/**
 * Changes the form.
 *
 * @param change what changes
 */
function edit(change: Partial<SitlSetup>): void {
  form.value = { ...form.value, ...change }
}
</script>

<style lang="postcss" scoped>
.lines {
  max-height: 240px;
  overflow: auto;
  font-family: var(--font-mono);
}
</style>
