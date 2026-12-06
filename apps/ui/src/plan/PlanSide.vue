<template>
  <aside class="plan-side" :aria-label="t('plan.side')">
    <div class="plan-side-group">
      <CommandButton command="mission.write" look="primary" icon-position="left" />
      <CommandButton command="mission.read" icon-position="left" />
      <CommandButton command="mission.load" icon-position="left" />
      <CommandButton command="mission.save" icon-position="left" />
    </div>
    <p class="plan-side-progress" role="status" data-testid="mission-progress">{{ progressText }}</p>
    <dl class="plan-side-stats" :title="t('plan.stats.note')">
      <div><dt>{{ t('plan.stats.items') }}</dt><dd data-testid="plan-items">{{ stats.items }}</dd></div>
      <div><dt>{{ t('plan.stats.distance') }}</dt><dd>{{ metres(stats.distance) }}</dd></div>
      <div><dt>{{ t('plan.stats.highest') }}</dt><dd>{{ metres(stats.highest) }}</dd></div>
    </dl>
    <label class="plan-side-field">
      <span>{{ t('plan.defaultAlt') }}</span>
      <NumberInput
        data-testid="plan-default-alt"
        :model-value="plan.defaults.alt"
        @update:model-value="setAltitude"
      />
    </label>
    <PlanValidity />
  </aside>
</template>

<script setup lang="ts">
// The side of the Flight Planner: the buttons that write and read the vehicle's mission and open and save files, how far a
// transfer is, the mission's numbers, the altitude new items get, and what is wrong with the mission.
import { NumberInput } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { MissionStore } from '../backend/mission'
import PlanValidity from './PlanValidity.vue'
import { usePlan } from './state'

const props = defineProps<{
  /** How far the transfer under way is, or null. */
  progress: MissionStore['progress']['value']
}>()

const { t } = useI18n()
const { plan, stats } = usePlan()
const progressText = computed(() => {
  const at = props.progress

  return at === null ? '' : t(`mission.progress.${at.stage}`, { done: at.done, total: at.total })
})
const metres = (value: number | null): string => (value === null ? '–' : `${Math.round(value)} m`)

/**
 * Sets the altitude new items get.
 *
 * @param value metres (nothing is kept as it was)
 */
function setAltitude(value: number | null): void {
  if (value !== null) {
    plan.value.defaults.alt = value
  }
}
</script>
