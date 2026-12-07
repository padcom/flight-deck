<template>
  <aside class="plan-side" :aria-label="t('plan.side')">
    <label class="plan-side-field layer">
      <span>{{ t('cmd.plan.layerArg') }}</span>
      <Select :model-value="layer" :options="layers" data-testid="plan-layer" @update:model-value="show" />
    </label>
    <div v-if="kind !== null" class="plan-side-group">
      <CommandButton :command="`${kind}.write`" look="primary" icon-position="left" />
      <CommandButton :command="`${kind}.read`" icon-position="left" />
      <CommandButton v-if="kind === 'mission'" command="mission.clearVehicle" icon-position="none" />
    </div>
    <div class="plan-side-group">
      <CommandButton command="mission.load" icon-position="left" />
      <CommandButton command="mission.save" icon-position="left" />
      <CommandButton command="mission.import" icon-position="left" />
      <CommandButton command="mission.saveKml" icon-position="left" />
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
    <label class="plan-side-field">
      <span>{{ t('plan.defaultFrame') }}</span>
      <Select
        data-testid="plan-default-frame"
        :model-value="String(plan.defaults.frame)"
        :options="frames"
        @update:model-value="value => plan.defaults.frame = Number(value)"
      />
    </label>
    <PlanValidity />
  </aside>
</template>

<script setup lang="ts">
// The side of the Flight Planner: the buttons that write and read the vehicle's mission and open and save files, how far a
// transfer is, the mission's numbers, the altitude new items get, and what is wrong with the mission.
import { NumberInput, Select } from '@flight-deck/design'
import { FRAME_ABOVE_HOME, FRAME_ABSOLUTE, FRAME_TERRAIN } from '@flight-deck/mission'
import { CommandButton, useCommandRunner } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useMission } from '../backend/mission'
import PlanValidity from './PlanValidity.vue'
import { LAYERS, useAreas } from './areas'
import { usePlan } from './state'

const { progress } = useMission()

const { t } = useI18n()
const run = useCommandRunner()
const { plan, stats } = usePlan()
const progressText = computed(() => {
  const at = progress.value

  return at === null ? '' : t(`mission.progress.${at.stage}`, { done: at.done, total: at.total })
})
const { layer } = useAreas()
/** What is written and read: the polygon is not the vehicle's. */
const kind = computed(() => (layer.value === 'polygon' ? null : layer.value))
const layers = LAYERS.map(value => ({ value, label: t(`plan.layer.${value}`) }))

const FRAMES = [[FRAME_ABOVE_HOME, 'home'], [FRAME_ABSOLUTE, 'sea'], [FRAME_TERRAIN, 'terrain']] as const
const frames = FRAMES.map(([value, name]) => ({ value: String(value), label: t(`plan.frame.${name}`) }))

/**
 * Shows a layer.
 *
 * @param value the layer
 */
function show(value: unknown): void {
  void run('plan.layer', { layer: String(value) })
}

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
