<template>
  <Dialog class="command-confirm" :title="host.say(question.titleKey, params)" @close="emit('answer', false)">
    <p class="command-confirm-body">{{ host.say(question.bodyKey, params) }}</p>
    <p v-if="tapped" class="command-confirm-hint" role="status">{{ t('commands.confirm.holdHint') }}</p>
    <template #actions>
      <Button data-initial-focus data-answer="no" @click="emit('answer', false)">{{ t('commands.dialog.cancel') }}</Button>
      <HoldButton
        v-if="question.hold === true"
        :hold-ms="HOLD_MS"
        :arm-ms="IGNORE_MS"
        data-answer="yes"
        @held="emit('answer', true)"
        @tap="tapped = true"
      >{{ t('commands.confirm.hold') }}</HoldButton>
      <Button v-else variant="primary" data-answer="yes" @click="emit('answer', true)">{{ t('commands.confirm.ok') }}</Button>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
// The confirmation of a dangerous command (the registry's `confirm`): its title and what will happen, in the app's words, with
// Cancel first and focused (the safe choice: Enter alone never confirms), and the kit's hold-to-confirm when the question asks
// for it, a plain button otherwise. Escape is no.
import type { Confirmation } from '@flight-deck/commands'
import { Button, Dialog, HOLD_MS, HoldButton, IGNORE_MS } from '@flight-deck/design'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCommands } from '../host'

const props = defineProps<{
  /** The question. */
  question: Confirmation
}>()

const emit = defineEmits<{
  /** The user's answer: true to go ahead. */
  answer: [yes: boolean]
}>()

const { t } = useI18n()
const host = useCommands()
const params = computed(() => props.question.params ?? {})
/** The hold button was clicked: it has to be held, which is said. */
const tapped = ref(false)
</script>
