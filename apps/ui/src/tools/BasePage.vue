<template>
  <ToolPage :title="t('tools.tab.base')" screen="MovingBase">
    <p class="note">{{ t('base.help') }}</p>
    <PortFields :port="form" :disabled="state.on" @update:port="port => edit(port)" />
    <Checkbox :model-value="form.rally" :disabled="state.on"
      data-testid="base-rally" @update:model-value="rally => edit({ rally })">
      {{ t('base.rally') }}
    </Checkbox>
    <label v-if="form.rally" class="field">
      <span>{{ t('base.alt') }}</span>
      <NumberInput :model-value="form.alt" :disabled="state.on" @update:model-value="alt => edit({ alt: alt ?? 0 })" />
    </label>
    <div class="actions">
      <CommandButton command="base.start" look="primary" icon-position="none" />
      <CommandButton command="base.stop" icon-position="none" />
    </div>
    <p v-if="state.on" role="status" data-testid="base-place">{{ place }}</p>
    <p v-if="state.on && state.rally" role="status">{{ rally }}</p>
  </ToolPage>
</template>

<script setup lang="ts">
// Mission Planner's Moving Base: where this computer is, on the map, and as the vehicle's rally point.
import { Checkbox, NumberInput } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'
import PortFields from '../config/PortFields.vue'
import ToolPage from '../config/ToolPage.vue'

const { t } = useI18n()
const { base: state, baseForm: form } = useTools().around
const place = computed(() => (state.value.place === null
  ? t('follow.waiting.gps')
  : t('base.place', { lat: state.value.place.lat.toFixed(6), lon: state.value.place.lon.toFixed(6) })))
const rally = computed(() => {
  const outcome = state.value.rally

  return outcome === null || outcome.ok ? t('base.moved') : t(outcome.reasonKey, outcome.reasonParams ?? {})
})

/**
 * Changes what is to be followed.
 *
 * @param change the change
 */
function edit(change: Partial<typeof form.value>): void {
  form.value = { ...form.value, ...change }
}
</script>
