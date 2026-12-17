<template>
  <Dialog class="action-editor" :title="heading" @close="emit('close')">
    <form :id="formId" class="command-args-form" novalidate @submit.prevent="save">
      <div class="command-arg">
        <label class="command-arg-label" :for="`${formId}-name`">{{ t('flight.actionsLayout.name') }}</label>
        <TextInput
          :id="`${formId}-name`" v-model="label" data-initial-focus data-testid="action-name" :placeholder="ownName"
          autocomplete="off"
        />
      </div>
      <Checkbox v-if="edit.asking !== null && hasArgs" v-model="askEach" data-testid="action-ask">
        {{ t('flight.actionsLayout.askEach') }}
      </Checkbox>
      <template v-if="hasArgs && !askEach">
        <p class="words">{{ t('flight.actionsLayout.fixed') }}</p>
        <ArgsFields
          v-if="choices !== null" ref="fields" :schema="edit.schema" :prefill="edit.prefill" :choices="choices" :tried="tried"
        />
      </template>
    </form>
    <template #actions>
      <Button @click="emit('close')">{{ t('flight.actionsLayout.cancel') }}</Button>
      <Button variant="primary" type="submit" :form="formId" data-answer="yes">{{ t('flight.actionsLayout.save') }}</Button>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
// An action of the Actions view, as it is added or changed: the name of its button (none: the command's words), and, for a
// command that takes arguments, either that it asks for them each time (a pair's asking command) or the values it always runs
// with, in the fields the commands' dialog has. The chooser of the vehicle's modes has a name only.
import type { Args } from '@flight-deck/commands'
import { Button, Checkbox, Dialog, TextInput } from '@flight-deck/design'
import { type ArgChoices, ArgsFields, useCommands } from '@flight-deck/ui-commands'
import { computed, onMounted, ref, shallowRef, useId, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { useVehicle } from '../backend/vehicle'
import { type FlightContext, choicesOf } from '../commands'
import { listLabel, unnamed } from '../flight/actionLabels'
import { editOf, editedAction, takesValues } from './actionEdit'
import type { ActionItem } from '../flight/actionsLayout'

const props = defineProps<{
  /** The action as it is (a new one: the command chosen, and the arguments of the palette's row). */
  item: ActionItem
  /** Whether it is a new one. */
  adding: boolean
}>()

const emit = defineEmits<{
  /** It is to be so. */
  save: [item: { command: string, args: Args, label: string }]
  /** It is to stay as it was. */
  close: []
}>()

const { t } = useI18n()
const host = useCommands()
const formId = useId()
const source = { vehicle: useVehicle(), say: t, context: host.context(), find: (id: string) => host.registry.get(id) }

/**
 * The action as the dialog opens: a new question is a new dialog, so it is read once.
 *
 * @returns it
 */
const opened = (): ActionItem => props.item
const edit = editOf(opened(), source.find)
const hasArgs = takesValues(edit)
const askEach = ref(edit.askEach)
const label = ref(opened().label ?? '')
const ownName = listLabel(unnamed(opened()), source)
const heading = computed(() => t(
  props.adding ? 'flight.actionsLayout.addTitle' : 'flight.actionsLayout.changeTitle', { name: ownName },
))
const choices = shallowRef<ArgChoices | null>(null)
const fields = useTemplateRef<InstanceType<typeof ArgsFields>>('fields')
const tried = ref(false)

onMounted(async () => {
  const command = source.find(edit.real)
  choices.value = command === undefined ? {} : await choicesOf(command as never, host.context() as FlightContext)
})

/** OK: the action, once its values are right; otherwise their problems are shown. */
function save(): void {
  tried.value = true
  const action = editedAction(edit, opened(), askEach.value, fields.value)
  if (action !== null) {
    emit('save', { ...action, label: label.value.trim() })
  }
}
</script>

<style lang="postcss" scoped>
.words {
  margin: 0;
  color: var(--color-text-muted);
}
</style>
