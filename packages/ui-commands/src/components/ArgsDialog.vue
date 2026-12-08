<template>
  <Dialog class="command-args" :title="host.say(command.labelKey)" @close="emit('answer', null)">
    <p v-if="warning !== null" class="command-args-warning" data-testid="args-warning">{{ warning }}</p>
    <form :id="formId" class="command-args-form" novalidate @submit.prevent="submit(false)">
      <div v-for="field in fields" :key="field.name" class="command-arg" :data-arg="field.name">
        <Checkbox
          v-if="field.spec.type === 'boolean'"
          v-model="values[field.name] as boolean"
          :aria-describedby="field.problemId"
        >{{ field.label }}</Checkbox>
        <template v-else>
          <label class="command-arg-label" :for="field.id">{{ field.label }}</label>
          <Select
            v-if="field.spec.type === 'enum' || field.options.length > 0"
            :id="field.id"
            v-model="values[field.name] as string"
            :options="field.options"
            :aria-describedby="field.problemId"
            @update:model-value="adopt(field.name)"
          />
          <NumberInput
            v-else-if="field.spec.type === 'number'"
            :id="field.id"
            v-model:text="values[field.name] as string"
            :model-value="null"
            :invalid="field.problem !== null"
            :aria-describedby="field.problemId"
          />
          <TextInput
            v-else
            :id="field.id"
            v-model="values[field.name] as string"
            :invalid="field.problem !== null"
            :aria-describedby="field.problemId"
            autocomplete="off"
          />
        </template>
        <p v-if="field.problem !== null" :id="field.problemId" class="command-arg-problem">{{ field.problem }}</p>
      </div>
    </form>
    <template #actions>
      <Button data-answer="no" @click="emit('answer', null)">{{ t('commands.dialog.cancel') }}</Button>
      <HoldButton v-if="command.dangerous === true" :hold-ms="HOLD_MS" :arm-ms="IGNORE_MS" data-answer="yes" @held="submit(true)">
        {{ okLabel }}
      </HoldButton>
      <Button v-else variant="primary" type="submit" :form="formId" data-answer="yes">{{ okLabel }}</Button>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
// The dialog of an asking command (the registry's `ask`, docs/ELECTRON-UI.md "a pair"): a form made from the real command's
// argument schema (a number or a string in a text field, or a list when the app gives its choices as the dialog opens; a boolean
// as a tick box, an enumeration as a list; one that only matters as another is, only then), prefilled, checked
// with the registry's own checks (argsForm.ts) and, when they pass, answered with the arguments. Its OK is the confirmation:
// for a dangerous command it is held, so Enter alone never confirms. Problems are shown once OK has been tried.
import type { ArgSpec, Args, Command } from '@flight-deck/commands'
import { Button, Checkbox, Dialog, HOLD_MS, HoldButton, IGNORE_MS, NumberInput, Select, TextInput } from '@flight-deck/design'
import { computed, ref, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import { type FieldValues, argsOf, askedFor, fieldProblems, initialFields } from '../argsForm'
import type { ArgChoices } from '../dialogs'
import { useCommands } from '../host'

const props = withDefaults(defineProps<{
  /** The real command, whose arguments are asked for. */
  command: Command<unknown>
  /** The values the form starts from. */
  prefill: Args
  /** What arguments may be chosen from (none: they are typed). */
  choices?: ArgChoices
}>(), { choices: () => ({}) })

const emit = defineEmits<{
  /** The arguments, or null when the user cancelled. */
  answer: [args: Args | null]
}>()

const { t } = useI18n()
const host = useCommands()
const uid = useId()
const formId = `${uid}-form`
/**
 * What the value chosen for an argument sets.
 *
 * @param name the argument
 * @param fields the fields
 * @returns other fields
 */
function setBy(name: string, fields: FieldValues): FieldValues {
  return { ...props.choices[name]?.find(({ value }) => value === fields[name])?.sets }
}

/**
 * The fields as the dialog opens: a new question is a new dialog, so they are made once.
 *
 * @returns the fields, prefilled
 */
function initial(): FieldValues {
  const fields = initialFields(props.command.args ?? {}, props.prefill)

  return Object.assign(fields, ...Object.keys(props.choices).map(name => setBy(name, fields))) as FieldValues
}

const values = ref(initial())
/** What is asked for: some arguments only matter as others are. */
const schema = computed(() => askedFor(props.command.args ?? {}, values.value))

/**
 * Sets what the value chosen for an argument sets.
 *
 * @param name the argument
 */
function adopt(name: string): void {
  Object.assign(values.value, setBy(name, values.value))
}
const tried = ref(false)
const problems = computed(() => fieldProblems(schema.value, argsOf(schema.value, values.value)))
/** What the command would be confirmed with: here it is not asked again, so it is said. */
const warning = computed(() => {
  const question = props.command.confirmation?.(host.context(), argsOf(schema.value, values.value)) ?? null

  return question === null ? null : host.say(question.bodyKey, question.params)
})
const okLabel = computed(() => host.say(props.command.buttonLabelKey ?? props.command.labelKey))

/**
 * The words of an argument's label, with its unit.
 *
 * @param spec the argument
 * @returns the label
 */
function labelOf(spec: ArgSpec): string {
  const unit = spec.type === 'number' ? spec.unit : undefined

  return unit === undefined ? host.say(spec.labelKey) : `${host.say(spec.labelKey)} (${unit})`
}

/**
 * The choices the app gave for an argument, with the value it starts from when that isn't one of them (it stays choosable).
 *
 * @param name the argument's name
 * @returns the choices (none: the argument is typed)
 */
function givenOf(name: string): { value: string, label: string }[] {
  const given = Object.hasOwn(props.choices, name) ? props.choices[name]! : []
  const start = String(initial()[name])
  const kept = given.length === 0 || given.some(choice => choice.value === start)

  return kept ? [...given] : [{ value: start, label: start }, ...given]
}

/**
 * The choices of an argument: an enumeration's options by index, in the app's words; else those the app gave.
 *
 * @param name the argument's name
 * @param spec the argument
 * @returns the choices (none for an argument that has none)
 */
function optionsOf(name: string, spec: ArgSpec): { value: string, label: string }[] {
  return spec.type === 'enum'
    ? spec.options.map((option, at) => ({ value: String(at), label: host.say(option.labelKey) }))
    : givenOf(name)
}

const fields = computed(() => Object.entries(schema.value).map(([name, spec]) => {
  const problem = tried.value ? problems.value[name] : undefined

  return {
    name,
    spec,
    id: `${uid}-${name}`,
    label: labelOf(spec),
    options: optionsOf(name, spec),
    problem: problem === undefined ? null : host.say(problem.key, problem.params),
    problemId: problem === undefined ? undefined : `${uid}-${name}-problem`,
  }
}))

/**
 * OK: the arguments when they are right; otherwise the problems are shown. A dangerous command's OK is only its hold.
 *
 * @param held whether it comes from the hold button
 */
function submit(held: boolean): void {
  tried.value = true
  const ok = Object.keys(problems.value).length === 0 && (held || props.command.dangerous !== true)
  if (ok) {
    emit('answer', argsOf(schema.value, values.value))
  }
}
</script>
