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
    <div class="actions"><CommandButton command="signing.keep.ask" icon-position="none" /></div>
    <template v-if="names.length > 0">
      <p class="note">{{ t('signing.keptHelp') }}</p>
      <ul class="kept" data-testid="signing-kept">
        <li v-for="name in names" :key="name">
          <span>{{ name }}</span>
          <CommandButton command="signing.load" :args="{ name }" icon-position="none" />
          <CommandButton command="signing.forget" :args="{ name }" icon-position="none" />
        </li>
      </ul>
    </template>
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
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'
import ToolPage from '../config/ToolPage.vue'

const { t } = useI18n()
const { passphrase, keys } = useTools().link
const names = computed(() => Object.keys(keys.kept.value))
</script>

<style lang="postcss" scoped>
.kept {
  padding: 0;
  list-style: none;
}

.kept li {
  display: flex;
  gap: var(--space-4);
  align-items: center;
  padding: var(--space-1) 0;
  border-bottom: 1px solid var(--color-border);
}

.kept span {
  flex: 1;
}
</style>
