<template>
  <ToolPage :title="title" screen="ConfigCubeID">
    <p class="note">{{ t('cubeid.help') }}</p>
    <ConfigPage v-if="page.items.length > 0" class="pass" :page="page" :title="t('cubeid.passthrough')" />
    <PortFields :port="cubeid.port.value" :disabled="busy" @update:port="port => (cubeid.port.value = port)" />
    <div class="actions">
      <CommandButton command="cubeid.start" look="primary" icon-position="none" />
      <CommandButton command="cubeid.stop" icon-position="none" />
    </div>
    <p role="status" data-testid="cubeid-state">{{ t(`cubeid.phase.${state.phase}`) }} {{ why }}</p>
    <ProgressBar v-if="state.phase === 'write'" :value="state.progress" :label="t('cubeid.phase.write')" />
  </ToolPage>
</template>

<script setup lang="ts">
// Mission Planner's CubeID Update: the flight controller's serial passthrough, and the firmware of the module at the end of it.
import { ProgressBar } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import { useTools } from '../backend/tools'
import ConfigPage from './ConfigPage.vue'
import PortFields from './PortFields.vue'
import ToolPage from './ToolPage.vue'
import type { PageDescriptor } from './descriptor'

defineProps<{
  /** Its title. */
  title: string
}>()

const { t } = useI18n()
const params = useParams()
const { cubeid } = useTools()
const { state } = cubeid
const busy = computed(() => ['download', 'wait', 'write'].includes(state.value.phase))
const why = computed(() => (state.value.reasonKey === undefined ? '' : t(state.value.reasonKey)))
const page = computed<PageDescriptor>(() => ({
  screen: 'ConfigCubeID', actions: [],
  items: ['SERIAL_PASS2', 'SERIAL_PASSTIMO'].filter(name => params.has(name))
    .map(id => ({ kind: 'param', id, control: id, numeric: true })),
}))
</script>

<style lang="postcss" scoped>
.pass {
  padding: 0;
  overflow: visible;
}
</style>
