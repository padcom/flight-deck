<template>
  <ToolPage :title="title" screen="ConfigAdvanced">
    <table class="tools">
      <tbody>
        <tr v-for="{ tab, about } in TOOLS" :key="tab">
          <th scope="row"><Button :data-tool="tab" @click="open(tab)">{{ t(`tools.tab.${tab}`) }}</Button></th>
          <td>{{ t(about) }}</td>
        </tr>
        <tr>
          <th scope="row"><CommandButton command="nav.logs" icon-position="none" /></th>
          <td>{{ t('setup.advanced.logs') }}</td>
        </tr>
      </tbody>
    </table>
  </ToolPage>
</template>

<script setup lang="ts">
// Mission Planner's Advanced: a button for each of its tools, with what it is for. They are on the Tools and Logs screens here.
import { Button } from '@flight-deck/design'
import { CommandButton, useCommandRunner } from '@flight-deck/ui-commands'
import { useI18n } from 'vue-i18n'
import { useToolTab } from '../tools/toolTab'
import ToolPage from './ToolPage.vue'

defineProps<{
  /** Its title. */
  title: string
}>()

/** The tools, in Mission Planner's order, and the messages that say what each is for. */
const TOOLS = [
  { tab: 'warnings', about: 'warnings.help' },
  { tab: 'inspector', about: 'setup.advanced.inspector' },
  { tab: 'proximity', about: 'setup.advanced.proximity' },
  { tab: 'signing', about: 'signing.help' },
  { tab: 'outputs', about: 'outputs.help' },
  { tab: 'follow', about: 'follow.help' },
  { tab: 'base', about: 'base.help' },
] as const

const { t } = useI18n()
const run = useCommandRunner()
const shown = useToolTab()

/**
 * Opens a tool.
 *
 * @param tab its tab on the Tools screen
 */
function open(tab: string): void {
  shown.value = tab
  void run('nav.tools')
}
</script>

<style lang="postcss" scoped>
.tools th,
.tools td {
  padding: var(--space-1) var(--space-3) var(--space-1) 0;
  text-align: left;
  vertical-align: middle;
}

.tools th :deep(.kit-button) {
  width: 100%;
  white-space: nowrap;
}
</style>
