<template>
  <Menu :label="label" :items="items" @select="run" />
</template>

<script setup lang="ts">
// A button that opens a list of commands.
import { Menu } from '@flight-deck/design'
import { useCommandRunner, useCommands } from '@flight-deck/ui-commands'
import { computed } from 'vue'

const props = defineProps<{
  /** What the button says. */
  label: string
  /** The commands' ids. */
  commands: readonly string[]
}>()

const host = useCommands()
const run = useCommandRunner()
const items = computed(() => props.commands.map(id => {
  const { labelKey, isEnabled } = host.registry.get(id)!

  return { id, label: host.say(labelKey), disabled: !isEnabled(host.context(), {}).enabled }
}))
</script>
