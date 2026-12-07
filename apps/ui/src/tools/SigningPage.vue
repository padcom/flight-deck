<template>
  <ToolPage :title="t('tools.tab.signing')" screen="Signing">
    <p class="note">{{ t('signing.help') }}</p>
    <label class="field">
      <span>{{ t('signing.passphrase') }}</span>
      <TextInput v-model="passphrase" type="password" data-testid="signing-passphrase" />
    </label>
    <div class="actions">
      <CommandButton command="signing.use" look="primary" icon-position="none" />
      <CommandButton command="signing.stop" icon-position="none" />
    </div>
    <p class="note">{{ t('signing.giveHelp') }}</p>
    <div class="actions">
      <CommandButton command="signing.give" icon-position="none" />
      <CommandButton command="signing.takeAway" icon-position="none" />
    </div>
  </ToolPage>
</template>

<script setup lang="ts">
// Signing the link's messages.
import { TextInput } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'
import ToolPage from '../config/ToolPage.vue'

const { t } = useI18n()
const { passphrase } = useTools().link
</script>
