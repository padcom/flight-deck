<template>
  <Dialog class="command-args" :title="host.say(command.labelKey)" @close="emit('answer', null)">
    <p v-if="command.helpKey !== undefined" class="command-args-help">{{ host.say(command.helpKey) }}</p>
    <p v-if="warning !== null" class="command-args-warning" data-testid="args-warning">{{ warning }}</p>
    <form :id="formId" class="command-args-form" novalidate @submit.prevent="submit(false)">
      <ArgsFields ref="form" :schema="command.args ?? {}" :prefill="prefill" :choices="choices" :tried="tried" />
    </form>
    <template #actions>
      <Button v-if="!required" data-answer="no" @click="emit('answer', null)">{{ t('commands.dialog.cancel') }}</Button>
      <HoldButton v-if="command.dangerous === true" :hold-ms="HOLD_MS" :arm-ms="IGNORE_MS" data-answer="yes" @held="submit(true)">
        {{ okLabel }}
      </HoldButton>
      <Button v-else variant="primary" type="submit" :form="formId" data-answer="yes">{{ okLabel }}</Button>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
// The dialog of an asking command (the registry's `ask`, docs/ELECTRON-UI.md "a pair"): a form of the real command's arguments
// (ArgsFields, with the choices the app gives as the dialog opens), prefilled, checked with the registry's own checks and, when
// they pass, answered with the arguments. Its OK is the confirmation: for a dangerous command it is held, so Enter alone never
// confirms. Problems are shown once OK has been tried.
import type { Args, Command } from '@flight-deck/commands'
import { Button, Dialog, HOLD_MS, HoldButton, IGNORE_MS } from '@flight-deck/design'
import { computed, ref, useId, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ArgChoices } from '../dialogs'
import { useCommands } from '../host'
import ArgsFields from './ArgsFields.vue'

const props = withDefaults(defineProps<{
  /** The real command, whose arguments are asked for. */
  command: Command<unknown>
  /** The values the form starts from. */
  prefill: Args
  /** What arguments may be chosen from (none: they are typed). */
  choices?: ArgChoices
  /** Whether it has no Cancel: who asks opens it again when it is closed otherwise. */
  required?: boolean
}>(), { choices: () => ({}), required: false })

const emit = defineEmits<{
  /** The arguments, or null when the user cancelled. */
  answer: [args: Args | null]
}>()

const { t } = useI18n()
const host = useCommands()
const formId = `${useId()}-form`
const form = useTemplateRef<InstanceType<typeof ArgsFields>>('form')
const tried = ref(false)
/** What the command would be confirmed with: here it is not asked again, so it is said. */
const question = computed(() => (form.value === null ? null : props.command.confirmation?.(host.context(), form.value.args)))
const warning = computed(() => (question.value ? host.say(question.value.bodyKey, question.value.params) : null))
const okLabel = computed(() => host.say(props.command.buttonLabelKey ?? props.command.labelKey))

/**
 * OK: the arguments when they are right; otherwise the problems are shown. A dangerous command's OK is only its hold.
 *
 * @param held whether it comes from the hold button
 */
function submit(held: boolean): void {
  tried.value = true
  const ok = Object.keys(form.value!.problems).length === 0 && (held || props.command.dangerous !== true)
  if (ok) {
    emit('answer', form.value!.args)
  }
}
</script>
