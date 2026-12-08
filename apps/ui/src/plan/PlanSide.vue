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
      <CommandMenu :label="t('plan.menu.files')" :commands="FILES" />
      <CommandMenu :label="t('plan.menu.layers')" :commands="LAYER_COMMANDS" />
    </div>
    <div v-if="kind === 'mission'" class="plan-side-group">
      <CommandButton command="mission.rehearse.ask" icon-position="none" />
    </div>
    <p class="plan-side-progress" role="status" data-testid="mission-progress">{{ progressText }}</p>
    <CommandButton v-if="progress !== null" command="mission.stop" icon-position="none" />
    <dl class="plan-side-stats" :title="t('plan.stats.note')">
      <div><dt>{{ t('plan.stats.items') }}</dt><dd data-testid="plan-items">{{ stats.items }}</dd></div>
      <div><dt>{{ t('plan.stats.distance') }}</dt><dd>{{ metres(stats.distance) }}</dd></div>
      <div><dt>{{ t('plan.stats.highest') }}</dt><dd>{{ metres(stats.highest) }}</dd></div>
    </dl>
    <PlanTime />
    <label class="plan-side-field">
      <span>{{ t('plan.defaultAlt', { unit: units.height }) }}</span>
      <NumberInput
        data-testid="plan-default-alt"
        :model-value="round(inHeight(plan.defaults.alt, units))"
        @update:model-value="setAltitude"
      />
    </label>
    <label class="plan-side-field">
      <span>{{ t('plan.lowAlt', { unit: units.height }) }}</span>
      <NumberInput
        data-testid="plan-low-alt" :model-value="inHeight(plan.defaults.low, units)"
        @update:model-value="value => plan.defaults.low = (value ?? 0) / LENGTHS[units.height]"
      />
    </label>
    <div class="plan-side-field">
      <Checkbox v-model="verify" data-testid="plan-verify">{{ t('plan.verify') }}</Checkbox>
    </div>
    <div class="plan-side-field">
      <Checkbox
        :model-value="plan.defaults.spline === true" data-testid="plan-spline"
        @update:model-value="value => plan.defaults.spline = value === true"
      >{{ t('plan.spline') }}</Checkbox>
    </div>
    <template v-for="(radius, kind) in radii" :key="kind">
      <label v-if="radius !== null" class="plan-side-field">
        <span>{{ t(`plan.radius.${kind}`, { unit: units.length }) }}</span>
        <NumberInput
          :data-radius="kind" :model-value="round(inLength(radius.metres, units))"
          @update:model-value="value => setRadius(radius!, value)"
        />
      </label>
    </template>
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
import { Checkbox, NumberInput, Select } from '@flight-deck/design'
import { FRAME_ABOVE_HOME, FRAME_ABSOLUTE, FRAME_TERRAIN } from '@flight-deck/mission'
import { CommandButton, useCommandRunner } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useMission } from '../backend/mission'
import CommandMenu from './CommandMenu.vue'
import PlanTime from './PlanTime.vue'
import PlanValidity from './PlanValidity.vue'
import { LAYERS, useAreas } from './areas'
import { usePreferences } from '../preferences'
import { LENGTHS, inHeight, inLength } from '../units'
import { type Radius, useRadius } from './radii'
import { usePlan } from './state'

const FILES = ['mission.append', 'mission.import', 'mission.saveKml', 'mission.savePlan']
const LAYER_COMMANDS = ['layer.add', 'layer.noFly', 'layer.airspace', 'layer.picture', 'layer.remove.ask']

const { progress } = useMission()

const { t } = useI18n()
const run = useCommandRunner()
const { plan, stats, verify } = usePlan()
const { units } = usePreferences()
const [waypoint, loiter] = [useRadius('waypoint'), useRadius('loiter')]
const radii = computed(() => ({ waypoint: waypoint.value, loiter: loiter.value }))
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

const round = (value: number): number => Math.round(value * 100) / 100
const metres = (value: number | null): string => (
  value === null ? '–' : `${Math.round(inLength(value, units.value))} ${units.value.length}`
)

/**
 * Sets a radius of the vehicle's.
 *
 * @param radius the radius
 * @param value the new one, in the unit chosen (nothing is kept as it was)
 */
function setRadius(radius: Radius, value: number | null): void {
  if (value !== null) {
    void run('mission.radius', { name: radius.name, value: value / LENGTHS[units.value.length] * radius.factor })
  }
}

/**
 * Sets the altitude new items get.
 *
 * @param value metres (nothing is kept as it was)
 */
function setAltitude(value: number | null): void {
  if (value !== null) {
    plan.value.defaults.alt = value / LENGTHS[units.value.height]
  }
}
</script>
