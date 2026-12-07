<template>
  <ToolPage :title="t('tools.tab.components')" screen="Components">
    <p class="note">{{ t('component.help') }}</p>
    <p v-if="components.length === 0" role="status">{{ t('component.none') }}</p>
    <div v-for="one in components" :key="one.id" class="actions" :data-component="one.id">
      <span>{{ t('component.name', { ...one }) }}</span>
      <CommandButton command="component.read" :args="{ component: one.id }" icon-position="none" />
    </div>
    <template v-if="read !== null && components.some(({ id }) => id === read!.component)">
      <p role="status" data-testid="component-state">
        {{ t(`component.state.${read.state.kind}`, { count: read.params.length }) }}
      </p>
      <TextInput
        v-if="read.params.length > 0" v-model="query" :placeholder="t('component.search')" :aria-label="t('component.search')"
      />
      <label v-for="param in found" :key="param.name" class="param">
        <span>{{ param.name }}</span>
        <NumberInput :model-value="param.value" @update:model-value="value => write(param.name, value)" />
      </label>
    </template>
  </ToolPage>
</template>

<script setup lang="ts">
// The parameters of the vehicle's components other than its autopilot.
import { NumberInput, TextInput } from '@flight-deck/design'
import { CommandButton, useCommandRunner } from '@flight-deck/ui-commands'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'
import ToolPage from '../config/ToolPage.vue'

const { t } = useI18n()
const run = useCommandRunner()
const { components, componentParams: read } = useTools().link
const query = ref('')
const found = computed(() => (read.value?.params ?? []).filter(({ name }) => (
  name.toLowerCase().includes(query.value.toLowerCase()))))

/**
 * Sets a parameter.
 *
 * @param name its name
 * @param value its value; nothing while none is typed
 */
function write(name: string, value: number | null): void {
  if (value !== null) {
    void run('component.set', { name, value })
  }
}
</script>

<style lang="postcss" scoped>
.param {
  display: grid;
  grid-template-columns: 20ch 16ch;
  gap: var(--space-4);
  align-items: center;
  font-family: var(--font-mono);
}
</style>
