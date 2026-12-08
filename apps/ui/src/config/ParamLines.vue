<template>
  <div class="lines">
    <ParamLine v-for="line in known" :key="line.names.join()" :names="line.names" :values="line.values" />
    <p v-if="hidden" class="note" data-testid="hidden-params">
      {{ t('setup.hidden') }}
      <CommandButton command="params.download" icon-position="none" />
    </p>
  </div>
</template>

<script setup lang="ts">
// The few parameters Mission Planner has on a page, one under the other. Most belong to a thing that is off: ArduPilot hides them
// until it is on, and so they are empty until the parameters are downloaded again.
import { CommandButton } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import ParamLine from './ParamLine.vue'
import type { Line } from './lines'

const props = defineProps<{
  /** The parameters. */
  lines: readonly Line[]
}>()

const { t } = useI18n()
const params = useParams()
/**
 * Whether the vehicle does not have a parameter.
 *
 * @param line the parameter
 * @returns true when it doesn't
 */
function isHidden(line: Line): boolean {
  return !line.names.some(name => params.has(name))
}

/**
 * Whether the vehicle's firmware knows a parameter.
 *
 * @param line the parameter
 * @returns true when it does
 */
function isKnown(line: Line): boolean {
  return line.names.some(name => params.meta(name) !== undefined)
}

/**
 * Those the vehicle has, or could have: its firmware knows them. A switch before the first it has is one it does without (Plane's
 * airspeed sensor is always on).
 */
const known = computed(() => {
  const first = Math.max(0, props.lines.findIndex(line => !isHidden(line)))

  return props.lines.slice(first).filter(line => !isHidden(line) || isKnown(line))
})
const hidden = computed(() => known.value.some(isHidden))
</script>

<style lang="postcss" scoped>
.lines {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  max-width: 560px;
}

.note {
  display: flex;
  gap: var(--space-3);
  align-items: center;
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}
</style>
