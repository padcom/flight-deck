<template>
  <!-- nothing is drawn -->
</template>

<script setup lang="ts">
// Notes which part of the earth the planner's map shows, for what is made of it.
import type { Size, View } from '@flight-deck/ui-map'
import { watchImmediate } from '@vueuse/core'
import { useTools } from '../backend/tools'
import { shownBox } from './shownBox'

const props = defineProps<{
  /** The size of the map. */
  size: Size
  /** What the map shows. */
  view: View
}>()

const { view: shown } = useTools().ground

watchImmediate([() => props.view, () => props.size], () => {
  shown.value = shownBox(props.view, props.size)
})
</script>
