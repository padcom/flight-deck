<template>
  <Tabs v-model="tab" class="tools-screen" :label="t('tools.label')" :tabs="tabs" data-testid="tools">
    <template #inspector><InspectorPage v-if="tab === 'inspector'" /></template>
    <template #sensors><SensorsPage v-if="tab === 'sensors'" /></template>
    <template #simulation><SimulationPage v-if="tab === 'simulation'" /></template>
    <template #outputs><OutputsPage v-if="tab === 'outputs'" /></template>
    <template #follow><FollowPage v-if="tab === 'follow'" /></template>
    <template #base><BasePage v-if="tab === 'base'" /></template>
    <template #map3d><Map3dPage v-if="tab === 'map3d'" /></template>
    <template #proximity><ProximityPage v-if="tab === 'proximity'" /></template>
    <template #passthrough><PassthroughPage v-if="tab === 'passthrough'" /></template>
    <template #remoteId><RemoteIdPage v-if="tab === 'remoteId'" /></template>
    <template #components><ComponentsPage v-if="tab === 'components'" /></template>
    <template #signing><SigningPage v-if="tab === 'signing'" /></template>
    <template #warnings><WarningsPage v-if="tab === 'warnings'" /></template>
  </Tabs>
</template>

<script setup lang="ts">
// The tools: those of Mission Planner's that are reached by its hidden screen (Ctrl+F).
import { Tabs } from '@flight-deck/design'
import { useI18n } from 'vue-i18n'
import Map3dPage from '../map3d/Map3dPage.vue'
import BasePage from './BasePage.vue'
import ComponentsPage from './ComponentsPage.vue'
import FollowPage from './FollowPage.vue'
import InspectorPage from './InspectorPage.vue'
import OutputsPage from './OutputsPage.vue'
import PassthroughPage from './PassthroughPage.vue'
import ProximityPage from './ProximityPage.vue'
import RemoteIdPage from './RemoteIdPage.vue'
import SensorsPage from './SensorsPage.vue'
import SigningPage from './SigningPage.vue'
import SimulationPage from './SimulationPage.vue'
import WarningsPage from './WarningsPage.vue'
import { useToolTab } from './toolTab'

const { t } = useI18n()
const tab = useToolTab()
const TABS = [
  'inspector',
  'sensors',
  'proximity',
  'map3d',
  'simulation',
  'outputs',
  'follow',
  'base',
  'passthrough',
  'remoteId',
  'components',
  'signing',
  'warnings',
]
const tabs = TABS.map(id => ({ id, label: t(`tools.tab.${id}`) }))
</script>

<style lang="postcss" scoped>
.tools-screen {
  height: 100%;
  min-height: 0;
  overflow: auto;
}
</style>
