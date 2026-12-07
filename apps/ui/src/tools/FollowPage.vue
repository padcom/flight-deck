<template>
  <ToolPage :title="t('tools.tab.follow')" screen="FollowMe">
    <p class="note">{{ t('follow.help') }}</p>
    <PortFields :port="form" :disabled="state.on" @update:port="port => edit(port)" />
    <label class="field">
      <span>{{ t('cmd.act.alt') }}</span>
      <NumberInput
        :model-value="form.alt" :disabled="state.on" data-testid="follow-alt"
        @update:model-value="alt => edit({ alt: alt ?? 0 })"
      />
    </label>
    <label class="field">
      <span>{{ t('follow.hz') }}</span>
      <NumberInput
        :model-value="form.hz" :disabled="state.on" data-testid="follow-hz" @update:model-value="hz => edit({ hz: hz ?? 1 })"
      />
    </label>
    <div class="actions">
      <CommandButton command="follow.start" look="primary" icon-position="none" />
      <CommandButton command="follow.stop" icon-position="none" />
    </div>
    <p role="status" class="note" data-testid="follow-status">{{ status }}</p>
  </ToolPage>
</template>

<script setup lang="ts">
// Mission Planner's Follow Me: the vehicle follows a GPS of this computer's.
import { NumberInput } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'
import PortFields from '../config/PortFields.vue'
import ToolPage from '../config/ToolPage.vue'

const { t } = useI18n()
const { follow: state, followForm: form } = useTools().link
const status = computed(() => (state.value.on ? t(state.value.waiting ?? 'follow.going') : ''))

/**
 * Changes the form.
 *
 * @param change what changes
 */
function edit(change: Partial<typeof form.value>): void {
  form.value = { ...form.value, ...change }
}
</script>
