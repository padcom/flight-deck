<template>
  <div class="log-browser">
    <header class="bar">
      <CommandButton command="log.open" icon-position="left" />
      <template v-if="!log">
        <CommandButton v-for="command in FILES" :key="command" :command="command" icon-position="none" />
      </template>
      <template v-if="log">
        <strong data-testid="log-name">{{ log.name }}</strong>
        <span class="muted">{{ about }}</span>
        <DropPanel icon="save" actions :label="t('logs.saveAs')" :title="t('logs.saveAs')">
          <CommandButton v-for="command in SAVES" :key="command" :command="command" icon-position="none" />
        </DropPanel>
        <CommandButton command="log.close" icon-position="none" />
      </template>
      <span v-else-if="logs.opening.value">{{ t('logs.opening') }}</span>
    </header>
    <VehicleLogs v-if="log === null" />
    <SplitPane v-else v-model="split" class="panes" :label="t('logs.resize')">
      <template #first><LogTree :tables="log.tables" :expressions="expressions" :words="logs.words.value" /></template>
      <template #second>
        <Tabs v-model="tab" class="log-tabs" :label="t('logs.label')" :tabs="tabs">
          <template #graph>
            <form class="bar" @submit.prevent="plot">
              <TextInput
                v-model="typed" class="expression" :placeholder="t('logs.expression')" :aria-label="t('cmd.log.expressionArg')"
              />
              <Button type="submit">{{ t('cmd.log.plotButton') }}</Button>
              <CommandButton command="log.showAll" icon-position="none" />
              <CommandButton command="log.unplotAll" icon-position="none" />
            </form>
            <div class="bar" role="group" :aria-label="t('logs.marksLabel')">
              <Select v-model="ready" :options="readies" :aria-label="t('logs.ready')" class="ready" data-testid="log-ready" />
              <label v-for="kind in KINDS" :key="kind" :data-marks-of="kind">
                <input v-model="kinds" type="checkbox" :value="kind"> {{ t(`logs.marks.${kind}`) }}
              </label>
            </div>
            <LogAxes v-if="graphs.length > 1" :graphs="graphs" :axes="logs.axes.value" />
            <p v-if="graphs.length === 0" class="muted">{{ t('logs.nothing') }}</p>
            <LogChart
              :log="log" :graphs="graphs" :shown="logs.shown.value" :marks="marked"
              :axes="logs.axes.value" :time="picked" class="chart"
              @show="show" @point="at => time = at"
            />
            <div v-if="log.track.length > 0" class="log-map"><LogMap :log="log" :time="time" @pick="pick" /></div>
          </template>
          <template #spectrum><LogSpectrum v-if="tab === 'spectrum'" /></template>
          <template #data><LogRows v-if="tab === 'data'" :tables="log.tables" /></template>
          <template #pictures><LogPictures v-if="tab === 'pictures'" /></template>
          <template #messages>
            <ol class="list">
              <li v-for="(one, i) in story" :key="i" :class="one.kind">

                <time>{{ one.time.toFixed(1) }} s</time>
                {{ one.kind === 'modes' ? t('logs.mode', { mode: one.text }) : one.text }}
              </li>
            </ol>
          </template>
          <template #params>
            <div class="bar"><CommandButton command="log.params" icon-position="none" /></div>
            <dl class="params">
              <template v-for="one in log.params" :key="one.name">
                <dt>{{ one.name }}</dt>
                <dd>{{ numberText(one.value) }}</dd>
              </template>
            </dl>
          </template>
          <template #analysis>
            <p v-if="log.findings.length === 0">{{ t('logs.noFindings') }}</p>
            <ul class="list">
              <li v-for="one in log.findings" :key="one.id" :class="one.standing" :data-finding="one.id">
                <strong>{{ t(`logs.standing.${one.standing}`) }}</strong>
                {{ t(`logs.finding.${one.id}`, { value: numberText(Number(one.value.toFixed(2))) }) }}
              </li>
            </ul>
            <LogCompasses :fits="log.compasses" />
          </template>
        </Tabs>
      </template>
    </SplitPane>
  </div>
</template>

<script setup lang="ts">
// The log browser: a log's fields and expressions over them as graphs, where it flew, its messages, its parameters, and what it
// shows that deserves a look; or, when none is open, the logs on the vehicle.
import type { OpenLog } from '@flight-deck/contract'
import { Button, DropPanel, Select, SplitPane, Tabs, TextInput } from '@flight-deck/design'
import { numberText } from '@flight-deck/numbers'
import { CommandButton, useCommandRunner } from '@flight-deck/ui-commands'
import { computed, ref } from 'vue'
import { namesSetting, persisted } from '../settings'
import { useI18n } from 'vue-i18n'
import type { Stretch } from '../backend/logs'
import { useTools } from '../backend/tools'
import LogAxes from './LogAxes.vue'
import LogChart from './LogChart.vue'
import LogCompasses from './LogCompasses.vue'
import LogMap from './LogMap.vue'
import LogPictures from './LogPictures.vue'
import LogRows from './LogRows.vue'
import LogSpectrum from './LogSpectrum.vue'
import LogTree from './LogTree.vue'
import { KINDS, marksOf } from './notes'
import { readyFor } from './ready'
import VehicleLogs from './VehicleLogs.vue'

const { t, te } = useI18n()
const run = useCommandRunner()
const { logs } = useTools()
const { log, graphs } = logs
const split = ref(22)
const tab = ref('graph')
const typed = ref('')
const time = ref<number | null>(null)
const picked = ref<number | null>(null)
/** What is done with logs that are not open, and what the open one is saved as. */
const FILES = ['log.convert.ask', 'log.sort', 'log.inside', 'log.anonymize']
const SAVES = ['kml', 'gpx', 'matlab', 'waypoints', 'all', 'text', 'wide.ask'].map(id => `log.${id}`)
const TABS = ['graph', 'spectrum', 'data', 'messages', 'params', 'analysis', 'pictures']
const tabs = computed(() => TABS.map(id => ({ id, label: t(`logs.tab.${id}`) })))
const expressions = computed(() => graphs.value.map(graph => graph.expression))

/**
 * When a log begins and how long it is, as text.
 *
 * @param of the log
 * @returns the text
 */
function aboutOf(of: OpenLog): string {
  const { seconds, beginsAt } = of
  const length = t('logs.length', { minutes: Math.floor(seconds / 60), seconds: Math.floor(seconds % 60) })

  return beginsAt === null ? length : `${new Date(beginsAt * 1000).toLocaleString('en-GB')}, ${length}`
}

const about = computed(() => (log.value === null ? '' : aboutOf(log.value)))
const story = computed(() => (log.value === null ? [] : marksOf({ t, te }, log.value)))
const kinds = persisted(localStorage, 'flight-deck:log-marks', ['modes', 'errors'], namesSetting)
const marked = computed(() => story.value.filter(mark => kinds.value.includes(mark.kind)))
const readies = computed(() => [
  { value: '', label: t('logs.readyNone') },
  ...readyFor(log.value?.tables ?? []).map(({ name }) => ({ value: name, label: name.replaceAll('/', ': ') })),
])
const ready = computed({
  get: () => logs.ready.value,
  set: name => void (name === '' ? run('log.unplotAll') : run('log.ready', { name })),
})

/** Graphs the expression typed. */
function plot(): void {
  void run('log.plot', { expression: typed.value })
}

/**
 * Points at a time.
 *
 * @param at the time
 */
function pick(at: number): void {
  time.value = at
  picked.value = at
}

/**
 * Shows a stretch of time, or all.
 *
 * @param stretch the stretch
 */
function show(stretch: Stretch | null): void {
  void (stretch === null ? run('log.showAll') : run('log.show', { ...stretch }))
}
</script>

<style lang="postcss" scoped>
.log-browser {
  display: grid;
  grid-template-rows: auto 1fr;
  height: 100%;
  min-height: 0;
}

.bar {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  align-items: center;
  padding: var(--space-2) var(--space-3);
}

.expression {
  flex: 1;
}

.muted {
  color: var(--color-text-muted);
}

.panes {
  height: 100%;
}

.panes :deep(.first),
.panes :deep(.second) {
  display: grid;
  min-height: 0;
  overflow: hidden;
}

.log-tabs {
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.log-tabs :deep([role="tabpanel"]:not([hidden])) {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  overflow: auto;
}

.chart {
  flex: 3;
  min-height: 200px;
}

.log-map {
  position: relative;
  flex: 2;
  min-height: 160px;
}

.list {
  padding: var(--space-2) var(--space-4);
  margin: 0;
  list-style: none;
}

.list li {
  padding: var(--space-1) 0;
}

time {
  display: inline-block;
  min-width: 6em;
  font-family: var(--font-mono);
  color: var(--color-text-muted);
}

.params {
  columns: 280px auto;
  padding: var(--space-2) var(--space-4);
  margin: 0;
}

.params dt {
  float: left;
}

.params dd {
  font-family: var(--font-mono);
  text-align: end;
}

.errors {
  color: var(--color-error);
}

.ready {
  flex: 1;
}

.good strong {
  color: var(--color-ok);
}

.warning strong {
  color: var(--color-warn);
}

.bad strong {
  color: var(--color-error);
}
</style>
