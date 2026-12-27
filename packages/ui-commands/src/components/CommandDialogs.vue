<template>
  <ConfirmDialog v-if="request?.kind === 'confirm'" :key="key" :question="request.question" @answer="request.answer" />
  <ArgsDialog
    v-else-if="request?.kind === 'ask'"
    :key="key"
    :command="request.command"
    :prefill="request.prefill"
    :choices="request.choices"
    :required="request.command.id === required"
    @answer="request.answer"
  />
</template>

<script setup lang="ts">
// The registry's questions on the page: the one `createCommandDialogs` has open, as a confirmation or an asking command's
// dialog, its answer passed back. Put it once below `provideCommands`, by the palette.
import { computed, ref, watch } from 'vue'
import type { CommandDialogState } from '../dialogs'
import ArgsDialog from './ArgsDialog.vue'
import ConfirmDialog from './ConfirmDialog.vue'

const props = defineProps<{
  /** The questions. */
  dialogs: CommandDialogState
  /** The id of the command that must be answered now: its dialog has no Cancel. */
  required?: string | undefined
}>()

const request = computed(() => props.dialogs.current.value)
/** A new question is a new dialog, even of the same kind. */
const key = ref(0)
watch(request, () => {
  key.value += 1
})
</script>
