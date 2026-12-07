<template>
  <div class="ports">
    <label class="field">
      <span>{{ t('ports.port') }}</span>
      <Select
        :model-value="port.path"
        :options="pathOptions"
        :disabled="disabled"
        data-testid="tool-port"
        @update:model-value="path => emit('update:port', { ...port, path })"
      />
    </label>
    <label class="field">
      <span>{{ t('ports.baud') }}</span>
      <Select
        :model-value="String(port.baud)"
        :options="baudOptions"
        :disabled="disabled"
        data-testid="tool-baud"
        @update:model-value="baud => emit('update:port', { ...port, baud: Number(baud) })"
      />
    </label>
    <Button :disabled="disabled" data-testid="tool-ports" @click="tools.list()">{{ t('ports.refresh') }}</Button>
  </div>
</template>

<script setup lang="ts">
// The serial port a tool opens, and its speed. The ports are listed as the page opens, and again when asked.
import type { ToolPort } from '@flight-deck/contract'
import { Button, Select } from '@flight-deck/design'
import { computed, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'
import { BAUD_RATES } from '../commands/link'

const props = defineProps<{
  /** What is chosen. */
  port: ToolPort
  /** The vehicle's own ports that are offered too (SERIAL_CONTROL_DEV). */
  vehicle?: readonly number[]
  /** Whether it cannot be changed now. */
  disabled?: boolean
}>()
const emit = defineEmits<{
  /** Another was chosen. */
  'update:port': [port: ToolPort]
}>()

const { t } = useI18n()
const tools = useTools()
onMounted(() => tools.list())

/** The ports offered: those there are, and the one chosen if it is gone. */
const pathOptions = computed(() => {
  const own = tools.ports.value.map(p => ({ value: p.path, label: p.manufacturer ? `${p.path} (${p.manufacturer})` : p.path }))
  const listed = [
    ...own, ...(props.vehicle ?? []).map(n => ({ value: `vehicle:${n}`, label: t('ports.vehicle', { n: n + 1 }) })),
  ]
  const here = listed.some(option => option.value === props.port.path)

  return here ? listed : [{ value: props.port.path, label: props.port.path || t('ports.choose') }, ...listed]
})
const baudOptions = BAUD_RATES.map(baud => ({ value: String(baud), label: String(baud) }))
</script>

<style lang="postcss" scoped>
.ports {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  align-items: flex-start;
}

.field {
  display: grid;
  grid-template-columns: 10em minmax(0, 320px);
  gap: var(--space-3);
  align-items: center;
}
</style>
