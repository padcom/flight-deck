<template>
  <ToolPage :title="title" screen="ConfigAdvanced">
    <p class="note">{{ t('setup.advancedHelp') }}</p>
    <div class="actions">
      <CommandButton command="nav.tools" look="primary" icon-position="left" />
      <CommandButton command="nav.logs" icon-position="left" />
    </div>
  </ToolPage>
</template>

<script setup lang="ts">
// Mission Planner's Advanced: buttons to tools, which are on the Tools and Logs screens here.
import { CommandButton } from '@flight-deck/ui-commands'
import { useI18n } from 'vue-i18n'
import ToolPage from './ToolPage.vue'

defineProps<{
  /** Its title. */
  title: string
}>()

const { t } = useI18n()
</script>
