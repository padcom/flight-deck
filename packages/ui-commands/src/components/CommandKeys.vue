<template>
  <slot />
</template>

<script setup lang="ts">
// The keys of the commands as a component, for the place that provides the host: `provideCommands` and `useCommandKeys` can't
// be in one component (a component injects from those above it), so the root puts `<CommandKeys />` in its template.
import { useCommandKeys } from '../useCommandKeys'

const props = withDefaults(defineProps<{
  /** The active scopes, the most specific first (the global scope applies always). */
  scopes?: readonly string[]
}>(), { scopes: () => [] })

useCommandKeys(() => props.scopes)
</script>
