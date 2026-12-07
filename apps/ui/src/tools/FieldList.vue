<template>
  <dl>
    <div v-for="[name, value, unit] in message.fields" :key="name">
      <dt>
        <label v-if="isNumber(value)" :data-field="name">
          <input
            type="checkbox" :checked="picked(name)" :aria-label="t('inspector.draw', { name })"
            @change="turn(name)"
          > {{ name }}
        </label>
        <template v-else>{{ name }}</template>
      </dt>
      <dd>{{ value }} {{ unit }}</dd>
    </div>
  </dl>
</template>

<script setup lang="ts">
// The fields of a message, each of which can be drawn over time.
import type { HeardMessage } from '@flight-deck/contract'
import { useI18n } from 'vue-i18n'
import { type Pick, isNumber, keyOf, pickOf } from './fieldGraph'

const { message } = defineProps<{
  /** The message. */
  message: HeardMessage
}>()
const picks = defineModel<Pick[]>({ required: true })
const { t } = useI18n()

/**
 * Whether a field is this one.
 *
 * @param pick a field that is drawn
 * @param name the name of this one
 * @returns true when it is
 */
const isThis = (pick: Pick, name: string): boolean => pick.key === keyOf(message) && pick.field === name

/**
 * Whether a field is drawn.
 *
 * @param name its name
 * @returns true when it is
 */
const picked = (name: string): boolean => picks.value.some(pick => isThis(pick, name))

/**
 * Draws a field, or no more.
 *
 * @param name its name
 */
function turn(name: string): void {
  picks.value = picked(name) ? picks.value.filter(pick => !isThis(pick, name)) : [...picks.value, pickOf(message, name)]
}
</script>

<style lang="postcss" scoped>
dl {
  columns: 320px auto;
  margin: var(--space-2) 0 0;
}

dl div {
  display: flex;
  gap: var(--space-3);
  justify-content: space-between;
  break-inside: avoid;
}

dt {
  color: var(--color-text-muted);
}

dd {
  margin: 0;
  font-family: var(--font-mono);
  overflow-wrap: anywhere;
}
</style>
