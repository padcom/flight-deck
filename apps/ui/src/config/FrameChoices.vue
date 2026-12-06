<template>
  <fieldset class="frame-choices" :data-param="param" :data-status="status">
    <legend class="legend">{{ legend }}</legend>
    <div class="choices" role="radiogroup" :aria-label="legend">
      <button
        v-for="choice in choices"
        :key="choice.value"
        type="button"
        role="radio"
        class="choice"
        :class="{ chosen: choice.value === chosen, faded: !allowed(choice.value) }"
        :aria-checked="choice.value === chosen ? 'true' : 'false'"
        :disabled="disabled || !allowed(choice.value)"
        :data-value="choice.value"
        @click="emit('choose', choice.value)"
      >
        <img v-if="choice.image !== undefined" class="picture" :src="choice.image" alt="">
        <span class="name">{{ t(choice.labelKey, { value: choice.value }) }}</span>
      </button>
    </div>
    <FieldStatusLine
      :name="param"
      :facts="facts"
      :show="shown"
      :rejection="rejection"
      compact
      @keep="emit('keep')"
      @take="emit('take')"
    />
  </fieldset>
</template>

<script setup lang="ts">
// One parameter of a Frame Type page as Mission Planner draws it: its choices side by side, each with MP's picture, the one the
// parameter holds (or the draft) marked, the ones the frame cannot have faded and off (MP's 0.2 opacity), and under them what
// the parameter's field says (the vehicle's value, the draft, the write, a conflict). Choosing says `choose`; the page drafts.
import { type FieldFacts, shownValue, statusOf } from '@flight-deck/param-metadata'
import { FieldStatusLine } from '@flight-deck/ui-forms'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FrameChoice } from './frames'

const props = defineProps<{
  /** The parameter. */
  param: string
  /** What the group is called. */
  legend: string
  /** The choices. */
  choices: readonly FrameChoice[]
  /** The values that can be chosen now (undefined: all). */
  allowedValues?: readonly number[] | undefined
  /** The parameter's facts. */
  facts: FieldFacts
  /** Why its last write was rejected, in words. */
  rejection?: string | undefined
  /** Nothing can be chosen (no vehicle). */
  disabled: boolean
}>()

const emit = defineEmits<{
  /** A choice was made: its value. */
  choose: [value: number]
  /** The person keeps the draft over what the vehicle changed. */
  keep: []
  /** The person takes the vehicle's new value. */
  take: []
}>()

const { t } = useI18n()
const chosen = computed(() => shownValue(props.facts))
const status = computed(() => statusOf(props.facts))

/**
 * Whether a value can be chosen now.
 *
 * @param value the value
 * @returns true when it can
 */
const allowed = (value: number): boolean => props.allowedValues === undefined || props.allowedValues.includes(value)

/**
 * A value in words: its choice's name, else the number.
 *
 * @param value the value
 * @returns the words
 */
function shown(value: number): string {
  const choice = props.choices.find(c => c.value === value)

  return choice === undefined ? String(value) : t(choice.labelKey, { value })
}
</script>

<style lang="postcss" scoped>
.frame-choices {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
  margin: 0;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
}

.legend {
  padding: 0 var(--space-1);
  font-weight: 600;
}

.choices {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.choice {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  align-items: center;
  min-width: 96px;
  padding: var(--space-2);
  font: inherit;
  color: var(--color-text);
  cursor: pointer;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
}

.choice.chosen {
  background: var(--color-accent-soft);
  border-color: var(--color-accent);
}

.choice.faded {
  opacity: 0.2;
}

.choice:disabled {
  cursor: default;
}

.picture {
  max-width: 160px;
  height: 72px;
  object-fit: contain;
}

.name {
  font-size: var(--font-size-sm);
}
</style>
