<template>
  <div class="picks">
    <label v-for="(what, id) in functions" :key="id">
      <span>{{ t(`setup.pick.${id}`) }}</span>
      <Select
        :model-value="String(has(what))" :options="options(what)" :data-pick="id"
        @update:model-value="to => pick(what, Number(to))"
      />
    </label>
  </div>
</template>

<script setup lang="ts">
// Which output works a thing (a gimbal, a parachute): what Mission Planner picks on their pages, and the servo table the other
// way round. What is picked is drafts.
import { type ParamMeta, shownValue } from '@flight-deck/param-metadata'
import { Select } from '@flight-deck/design'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import { functionOf, outputsOf, outputsWith, picked } from './outputPick'

defineProps<{
  /** The functions (SERVOn_FUNCTION), by their names in the messages. */
  functions: Readonly<Record<string, number>>
}>()

const { t } = useI18n()
const params = useParams()

/**
 * A parameter's value, as it is to be.
 *
 * @param name the parameter
 * @returns the value; undefined when the vehicle has it not
 */
function valueOf(name: string): number | undefined {
  return shownValue(params.facts(name)) ?? undefined
}

/**
 * The name of a parameter's value.
 *
 * @param meta what is known of the parameter
 * @param value the value
 * @returns its name, or the value when it has none
 */
function namedValue(meta: ParamMeta | undefined, value: number): string {
  return meta?.values?.[value] ?? String(value)
}

/**
 * The output that has a function.
 *
 * @param what the function
 * @returns its number; 0 for none
 */
function has(what: number): number {
  return outputsWith(what, valueOf)[0] ?? 0
}

/**
 * The outputs to choose from, each with what it is for now.
 *
 * @param what the function
 * @returns them
 */
function options(what: number): { value: string, label: string }[] {
  const label = (output: number): string => {
    const name = functionOf(output)
    const now = valueOf(name)

    return [0, what].includes(now!)
      ? t('setup.table.servo', { n: output })
      : t('setup.pick.taken', { n: output, said: namedValue(params.meta(name), now!) })
  }

  return [{ value: '0', label: t('setup.pick.none') }, ...outputsOf(valueOf).map(n => ({ value: String(n), label: label(n) }))]
}

/**
 * Gives a function to an output.
 *
 * @param what the function
 * @param to the output; 0 for none
 */
function pick(what: number, to: number): void {
  picked(what, to, valueOf).forEach(([name, value]) => params.draft(name, value))
}
</script>

<style lang="postcss" scoped>
.picks {
  display: grid;
  gap: var(--space-2);
  max-width: 560px;
  font-size: var(--font-size-sm);
}

.picks label {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
  gap: var(--space-2);
  align-items: center;
}
</style>
