<template>
  <section class="plan-grid" :aria-label="t(`plan.layer.${layer}`)">
    <div class="plan-grid-bar">
      <template v-if="layer === 'fence'">
        <CommandButton
          v-for="kind in KINDS" :key="kind" command="fence.polygon" :args="{ kind }" :label="t(`plan.area.polygon.${kind}`)"
          icon-position="none"
        />
        <CommandButton
          v-for="kind in KINDS" :key="`c-${kind}`" command="fence.circle" :args="{ kind }" :label="t(`plan.area.circle.${kind}`)"
          icon-position="none"
        />
        <CommandButton command="fence.return" icon-position="none" />
      </template>
      <CommandButton v-if="layer === 'rally'" command="rally.draw" icon-position="none" />
      <template v-if="layer === 'polygon'">
        <CommandButton v-for="id in POLYGON_COMMANDS" :key="id" :command="id" icon-position="none" />
      </template>
      <CommandButton v-if="drawing !== null" command="area.done" look="primary" icon-position="none" />
      <CommandButton v-if="layer !== 'polygon'" command="area.open" icon-position="none" />
      <CommandButton v-if="layer !== 'polygon'" command="area.save" icon-position="none" />
      <CommandButton command="area.clear" icon-position="none" />
      <CommandButton command="mission.undo" icon-position="none" />
      <CommandButton command="mission.redo" icon-position="none" />
    </div>
    <p v-if="drawing !== null" class="area-note" role="status">{{ t(`plan.area.drawing.${drawing.what}`) }}</p>
    <div class="area-list">
      <template v-if="layer === 'fence'">
        <div v-for="(fence, i) in areas.fences" :key="i" class="area-row" :data-fence="i">
          <span>{{ i + 1 }}. {{ t(`plan.area.${fence.shape}.${fence.kind}`) }}</span>
          <label v-if="fence.shape === 'circle'">{{ t('plan.area.radius') }}
            <NumberInput :model-value="fence.radius" @update:model-value="radius => setRadius(i, radius)" />
          </label>
          <span v-else>{{ t('plan.area.corners', { count: fence.points.length }) }}</span>
          <Button @click="turn(i)">{{ t(`plan.area.turn.${fence.kind}`) }}</Button>
          <Button @click="change({ fences: areas.fences.filter((_, n) => n !== i) })">{{ t('plan.area.remove') }}</Button>
        </div>
      </template>
      <div v-if="layer === 'fence' && areas.returnPoint" class="area-row">
        <span>↩ {{ t('plan.area.returnPoint') }}</span>
        <Button @click="change({ returnPoint: null })">{{ t('plan.area.remove') }}</Button>
      </div>
      <template v-if="layer === 'rally'">
        <div v-for="(point, i) in areas.rally" :key="i" class="area-row" :data-rally="i">
          <span>R{{ i + 1 }}: {{ point.lat.toFixed(7) }}, {{ point.lon.toFixed(7) }}</span>
          <label>{{ t('plan.area.altitude') }}
            <NumberInput :model-value="point.alt" @update:model-value="alt => setAltitude(i, alt)" />
          </label>
          <Button @click="remove(`rally.${i}`)">{{ t('plan.area.remove') }}</Button>
        </div>
      </template>
      <p v-if="layer === 'polygon'" class="area-note">{{ t('plan.area.measured', { count: areas.polygon.length, hectares }) }}</p>
      <SurveyPanel v-if="layer === 'polygon' && areas.polygon.length > 1" />
      <p v-if="empty" class="area-note">{{ t(`plan.area.empty.${layer}`) }}</p>
    </div>
  </section>
</template>

<script setup lang="ts">
// The fences, the rally points or the polygon in the Flight Planner, in place of the waypoint grid.
import { Button, NumberInput } from '@flight-deck/design'
import { areaOf } from '@flight-deck/mission'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import SurveyPanel from './SurveyPanel.vue'
import { useAreas } from './areas'

const KINDS = ['inclusion', 'exclusion'] as const
const POLYGON_COMMANDS = [
  'polygon.draw',
  'polygon.import',
  'polygon.save',
  'polygon.toFence',
  'polygon.ofMission',
  'polygon.grow.ask',
  'pattern.structure',
]
const { t } = useI18n()
const { areas, layer, drawing, change, remove } = useAreas()
const hectares = computed(() => (areaOf(areas.value.polygon) / 10_000).toFixed(2))
const empty = computed(() => {
  const { fences, rally, polygon } = areas.value

  return { mission: 0, fence: fences.length, rally: rally.length, polygon: polygon.length }[layer.value] === 0
})

/**
 * Makes a fence one to stay out of, or in.
 *
 * @param index the fence
 */
function turn(index: number): void {
  change({
    fences: areas.value.fences.map((fence, i) => (
      i === index ? { ...fence, kind: fence.kind === 'inclusion' ? 'exclusion' : 'inclusion' } : fence
    )),
  })
}

/**
 * Sets a circle's radius.
 *
 * @param index the fence
 * @param radius metres (nothing is kept as it was)
 */
function setRadius(index: number, radius: number | null): void {
  if (radius !== null) {
    change({ fences: areas.value.fences.map((fence, i) => (i === index ? { ...fence, radius } : fence)) })
  }
}

/**
 * Sets a rally point's altitude.
 *
 * @param index the rally point
 * @param alt metres (nothing is kept as it was)
 */
function setAltitude(index: number, alt: number | null): void {
  if (alt !== null) {
    change({ rally: areas.value.rally.map((point, i) => (i === index ? { ...point, alt } : point)) })
  }
}
</script>
