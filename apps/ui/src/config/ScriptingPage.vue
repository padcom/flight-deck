<template>
  <ToolPage :title="title" screen="ConfigREPL">
    <p>{{ t('scripting.help') }}</p>
    <div class="actions">
      <CommandButton command="scripting.restart" icon-position="none" />
      <CommandButton command="scripting.stop" icon-position="none" />
    </div>
  </ToolPage>
</template>

<script setup lang="ts">
// Mission Planner's Script REPL talks to a part of ArduPilot that is gone (4.7 refuses it): what is left is stopping the scripts.
import { CommandButton } from '@flight-deck/ui-commands'
import { useI18n } from 'vue-i18n'
import ToolPage from './ToolPage.vue'

defineProps<{
  /** Its title. */
  title: string
}>()

const { t } = useI18n()
</script>
