<template>
  <ToolPage :title="title" screen="ConfigTerminal">
    <p class="note">{{ t('terminal.help') }}</p>
    <PortFields :port="terminal.port.value" :disabled="isOpen" @update:port="port => (terminal.port.value = port)" />
    <div class="actions">
      <CommandButton command="terminal.open" look="primary" icon-position="none" />
      <CommandButton command="terminal.close" icon-position="none" />
    </div>
    <pre class="text" tabindex="0" :aria-label="t('terminal.text')" data-testid="terminal-text">{{ text }}</pre>
    <form class="actions" @submit.prevent="send">
      <TextInput v-model="line" mono :aria-label="t('terminal.line')" :disabled="!isOpen" data-testid="terminal-line" />
      <Button type="submit" :disabled="!isOpen">{{ t('terminal.send') }}</Button>
    </form>
  </ToolPage>
</template>

<script setup lang="ts">
// Mission Planner's Terminal: the plain text of a device on a serial port (ArduPilot itself no longer has a command line).
import { Button, TextInput } from '@flight-deck/design'
import { CommandButton, useCommandRunner } from '@flight-deck/ui-commands'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'
import PortFields from './PortFields.vue'
import ToolPage from './ToolPage.vue'

defineProps<{
  /** Its title. */
  title: string
}>()

const { t } = useI18n()
const run = useCommandRunner()
const { terminal } = useTools()
const { text } = terminal
const isOpen = computed(() => terminal.state.value.path !== null)
const line = ref('')

/** Sends the line. */
function send(): void {
  void run('terminal.send', { line: line.value })
  line.value = ''
}
</script>

<style lang="postcss" scoped>
.text {
  height: 320px;
  padding: var(--space-3);
  margin: 0;
  overflow: auto;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  border: 1px solid var(--color-border);
}
</style>
