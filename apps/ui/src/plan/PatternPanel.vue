<template>
  <section class="plan-grid" :aria-label="title" data-testid="pattern">
    <div class="plan-grid-bar">
      <strong>{{ title }}</strong>
      <CommandButton command="pattern.put" look="primary" icon-position="none" />
      <CommandButton command="pattern.cancel" icon-position="none" />
    </div>
    <div class="area-list">
      <p class="area-note" role="status">{{ note }}</p>
      <div class="survey">
        <div class="survey-do">
          <Checkbox
            v-for="(_, name) in def.checks" :key="name" :model-value="draft.values[name] === 1" :data-pattern="name"
            @update:model-value="value => set({ ...draft.values, [name]: Number(value === true) })"
          >{{ t(labelOf(name)) }}</Checkbox>
        </div>
        <div class="survey-fields">
          <label v-for="(number, name) in def.numbers" :key="name">{{ t(labelOf(name)) }}{{ number.unit && ` (${number.unit})` }}
            <NumberInput
              :model-value="draft.values[name] ?? null" :data-pattern="name" @update:model-value="value => change(name, value)"
            />
          </label>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
// The pattern that is being made on the map, in place of the waypoint grid: what it is asked to be.
import { Checkbox, NumberInput } from '@flight-deck/design'
import { PATTERNS } from '@flight-deck/mission'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { type Draft, usePatterns } from './patterns'

const props = defineProps<{
  /** The pattern. */
  draft: Draft
}>()

/** The labels that are only a pattern's; the others are a survey's. */
const OWN = ['heading', 'slope', 'distance', 'legs', 'rounds', 'circle', 'returns']

const { t } = useI18n()
const { set, items } = usePatterns()
const def = computed(() => PATTERNS[props.draft.kind])
const title = computed(() => t(`cmd.pattern.${props.draft.kind}`))
const note = computed(() => {
  if (items.value === null) {
    return t('plan.reason.tooClose')
  }

  return t(props.draft.points.length === 0 ? 'plan.pattern.click' : 'plan.pattern.drag')
})

/**
 * What a field is called.
 *
 * @param name the field
 * @returns the message's key
 */
function labelOf(name: string): string {
  if (props.draft.kind === 'structure' && name === 'distance') {
    return 'cmd.survey.arg.facade'
  }

  return OWN.includes(name) ? `plan.pattern.${name}` : `cmd.survey.arg.${name}`
}

/**
 * Changes a number.
 *
 * @param name which
 * @param value the number (nothing is kept as it was)
 */
function change(name: string, value: number | null): void {
  if (value !== null) {
    set({ ...props.draft.values, [name]: value })
  }
}
</script>
