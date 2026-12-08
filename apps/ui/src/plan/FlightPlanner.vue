<template>
  <div class="plan" @keydown.esc="stopAdding">
    <SplitPane v-model="split" class="plan-split" direction="column" :label="t('plan.resize')" :min="20" :max="85">
      <template #first><PlanMap /></template>
      <template #second>
        <PatternPanel v-if="draft !== null" :draft="draft" />
        <section v-else-if="layer === 'mission'" class="plan-grid" :aria-label="t('plan.table.label')">
          <div class="plan-grid-bar">
            <CommandButton command="mission.add" icon-position="left" />
            <CommandButton command="mission.delete" icon-position="left" />
            <CommandButton command="mission.moveUp" icon-position="left" />
            <CommandButton command="mission.moveDown" icon-position="left" />
            <CommandMenu :label="t('plan.menu.edit')" :commands="EDIT" />
            <CommandMenu :label="t('plan.menu.patterns')" :commands="PATTERN_COMMANDS" />
            <CommandMenu :label="t('plan.menu.altitudes')" :commands="ALTITUDES" />
            <CommandButton command="mission.undo" icon-position="none" />
            <CommandButton command="mission.redo" icon-position="none" />
          </div>
          <EmptyState v-if="plan.items.length === 0" :title="t('plan.emptyTitle')" :help="t('plan.emptyHelp')" />
          <PlanTable v-else />
        </section>
        <AreaPanel v-else />
      </template>
    </SplitPane>
    <PlanSide />
  </div>
</template>

<script setup lang="ts">
// The Flight Planner, Mission Planner's Plan screen: the map with the mission over it, under it the waypoint grid (the bar
// between them moves, and stays where it was left), and at the side what reads and writes the vehicle's mission. Escape,
// wherever the focus is on the screen, leaves the mode in which a click on the map adds a waypoint.
import { EmptyState, SplitPane } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { useI18n } from 'vue-i18n'
import { persisted } from '../settings'
import AreaPanel from './AreaPanel.vue'
import CommandMenu from './CommandMenu.vue'
import PatternPanel from './PatternPanel.vue'
import PlanMap from './PlanMap.vue'
import PlanSide from './PlanSide.vue'
import PlanTable from './PlanTable.vue'
import { useAreas } from './areas'
import { usePatterns } from './patterns'
import { usePlan } from './state'
import './plan.css'

/** What is in the menus. */
const EDIT = [
  'mission.addNumber.ask',
  'mission.duplicate',
  'mission.coordinates.ask',
  'mission.circle.ask',
  'mission.splineCircle.ask',
  'mission.circleSurvey.ask',
  'mission.text.ask',
  'mission.reverse',
  'mission.rotate.ask',
  'mission.markAll',
  'mission.markNone',
  'mission.clear',
]
const PATTERN_COMMANDS = [
  'pattern.landing', 'pattern.vtolLanding', 'pattern.square', 'pattern.sector', 'pattern.structure', 'pattern.change',
]
const ALTITUDES = [
  'mission.altitudes.ask', 'mission.raise.ask', 'mission.overGround.ask', 'mission.keepGround', 'mission.elevation',
]

const { t } = useI18n()
const { adding, plan } = usePlan()
const { layer, drawing } = useAreas()
const { draft } = usePatterns()

/** A click on the map adds nothing any more. */
function stopAdding(): void {
  adding.value = false
  drawing.value = null
}

const split = persisted(localStorage, 'flight-deck:plan-split', 55, raw => (typeof raw === 'number' ? raw : undefined))
</script>
