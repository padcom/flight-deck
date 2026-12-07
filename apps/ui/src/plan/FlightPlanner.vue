<template>
  <div class="plan" @keydown.esc="stopAdding">
    <SplitPane v-model="split" class="plan-split" direction="column" :label="t('plan.resize')" :min="20" :max="85">
      <template #first><PlanMap /></template>
      <template #second>
        <section v-if="layer === 'mission'" class="plan-grid" :aria-label="t('plan.table.label')">
          <div class="plan-grid-bar">
            <CommandButton command="mission.add" icon-position="left" />
            <CommandButton command="mission.addNumber.ask" icon-position="none" />
            <CommandButton command="mission.delete" icon-position="left" />
            <CommandButton command="mission.moveUp" icon-position="left" />
            <CommandButton command="mission.moveDown" icon-position="left" />
            <CommandButton command="mission.duplicate" icon-position="none" />
            <CommandButton command="mission.clear" icon-position="none" />
            <CommandButton command="mission.circle.ask" icon-position="none" />
            <CommandButton command="mission.altitudes.ask" icon-position="none" />
            <CommandButton command="mission.overGround.ask" icon-position="none" />
            <CommandButton command="mission.elevation" icon-position="none" />
            <CommandButton command="mission.reverse" icon-position="none" />
            <CommandButton command="mission.undo" icon-position="none" />
            <CommandButton command="mission.redo" icon-position="none" />
          </div>
          <EmptyState v-if="plan.items.length === 0" :title="t('plan.emptyTitle')" :help="t('plan.emptyHelp')" />
          <PlanTable v-else />
        </section>
        <AreaPanel v-else />
      </template>
    </SplitPane>
    <PlanSide :progress="progress" />
  </div>
</template>

<script setup lang="ts">
// The Flight Planner, Mission Planner's Plan screen: the map with the mission over it, under it the waypoint grid (the bar
// between them moves, and stays where it was left), and at the side what reads and writes the vehicle's mission. Escape,
// wherever the focus is on the screen, leaves the mode in which a click on the map adds a waypoint.
import { EmptyState, SplitPane } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { useI18n } from 'vue-i18n'
import type { MissionStore } from '../backend/mission'
import { persisted } from '../settings'
import AreaPanel from './AreaPanel.vue'
import PlanMap from './PlanMap.vue'
import PlanSide from './PlanSide.vue'
import PlanTable from './PlanTable.vue'
import { useAreas } from './areas'
import { usePlan } from './state'
import './plan.css'

defineProps<{
  /** How far the transfer under way is, or null. */
  progress: MissionStore['progress']['value']
}>()

const { t } = useI18n()
const { adding, plan } = usePlan()
const { layer, drawing } = useAreas()

/** A click on the map adds nothing any more. */
function stopAdding(): void {
  adding.value = false
  drawing.value = null
}

const split = persisted(localStorage, 'flight-deck:plan-split', 55, raw => (typeof raw === 'number' ? raw : undefined))
</script>
