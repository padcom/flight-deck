<template>
  <section class="cal-page" :aria-label="title" :data-screen="legacy ? 'ConfigHWCompass' : 'ConfigHWCompass2'">
    <header class="head">
      <h2 class="title">{{ title }}</h2>
      <CommandButton v-if="params.state.value.kind === 'ready'" command="params.write" look="primary" icon-position="left" />
    </header>
    <div v-if="params.state.value.kind === 'ready'" class="block">
      <h3 class="label">{{ t('setup.compass.settings') }}</h3>
      <CompassPriority v-if="!legacy" />
      <ParamTable name="compass" />
      <div class="actions">
        <ParamLine class="learn" :names="['COMPASS_LEARN']" />
        <CommandButton command="vehicle.reboot" icon-position="none" />
      </div>
    </div>
    <fieldset class="block">
      <legend class="label">{{ t('config.ConfigHWCompass2.groupBoxonboardcalib') }}</legend>
      <p class="note">{{ t('setup.compass.help') }}</p>
      <div class="actions">
        <CommandButton command="cal.compass.start" look="primary" icon-position="none" />
        <CommandButton command="cal.compass.accept" look="flight" icon-position="none" />
        <CommandButton command="cal.compass.cancel" icon-position="none" />
      </div>
      <p class="status" :class="state.phase" data-testid="compass-status" :data-phase="state.phase" role="status">{{ status }}</p>
      <ul v-if="state.compasses.length > 0" class="compasses" data-testid="compass-progress">
        <li v-for="compass in state.compasses" :key="compass.id" class="compass" :data-compass="compass.id + 1">
          <span class="name">{{ t('setup.compass.compass', { n: compass.id + 1 }) }}</span>
          <ProgressBar :value="compassProgress(compass)" :label="t('setup.compass.progressOf', { n: compass.id + 1 })" />
          <span class="pct" data-testid="compass-pct">{{ t('setup.compass.pct', { pct: compass.pct }) }}</span>
        </li>
      </ul>
      <table v-if="reports.length > 0" class="reports" data-testid="compass-reports">
        <thead>
          <tr>
            <th scope="col">{{ t('setup.compass.col.compass') }}</th>
            <th scope="col">{{ t('setup.compass.col.result') }}</th>
            <th scope="col">{{ t('setup.compass.col.fitness') }}</th>
            <th scope="col">{{ t('setup.compass.col.offsets') }}</th>
            <th scope="col">{{ t('setup.compass.col.orientation') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in reports" :key="row.number" :data-report="row.number" :data-ok="row.ok ? 'true' : 'false'">
            <th scope="row">{{ t('setup.compass.compass', { n: row.number }) }}</th>
            <td :class="row.ok ? 'ok' : 'bad'">{{ row.ok ? t('setup.compass.success') : row.status }}</td>
            <td class="number">{{ row.fitness }}</td>
            <td class="number">{{ row.offsets }}</td>
            <td>{{ row.orientation ?? t('setup.compass.sameOrientation') }}</td>
          </tr>
        </tbody>
      </table>
      <p v-if="state.phase === 'reported'" class="note">{{ t('setup.compass.acceptNote') }}</p>
      <Banner v-show="state.phase === 'accepted'" tone="warn" data-testid="compass-reboot">
        {{ state.phase === 'accepted' ? t('setup.compass.rebootNeeded') : '' }}
        <template #actions>
          <CommandButton command="vehicle.reboot" icon-position="none" />
        </template>
      </Banner>
      <ParamLine v-if="params.has('COMPASS_CAL_FIT')" class="learn" :names="['COMPASS_CAL_FIT']" />
    </fieldset>
    <div class="block">
      <h3 class="label">{{ t('setup.compass.headingTitle') }}</h3>
      <p class="note">{{ t('setup.compass.headingHelp') }}</p>
      <div class="actions">
        <CommandButton command="vehicle.compassFromHeading.ask" icon-position="none" />
        <CommandButton command="vehicle.trustCompass" icon-position="none" />
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
// Mission Planner's Compass page (ConfigHWCompass2; ConfigHWCompass before the compass priorities, `legacy`), its Onboard Mag
// Calibration: the vehicle calibrates every compass while the user turns it round, every way; each compass's progress, then
// its report (the fitness, the offsets, an orientation it would change), which the user accepts (the vehicle keeps it, and
// uses it after a reboot: the page then offers the reboot) or cancels. The buttons are commands (commands/calibration.ts); the
// backend runs it (cal.compass.*). The compasses' parameters (use, external,
// orientation, priority) are over it, as a calibration is needed after they change.
import { Banner, ProgressBar } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCalibration } from '../backend/calibration'
import { useParams } from '../backend/params'
import CompassPriority from './CompassPriority.vue'
import ParamLine from './ParamLine.vue'
import ParamTable from './ParamTable.vue'
import { type ReportRow, compassProgress, reportRow } from './compassCal'

withDefaults(defineProps<{
  /** Its title. */
  title: string
  /** ConfigHWCompass (before the compass priorities). */
  legacy?: boolean
}>(), { legacy: false })

const { t } = useI18n()
const calibration = useCalibration()
const params = useParams()
const state = computed(() => calibration.compass.value)
const reports = computed(() => state.value.compasses.map(reportRow).filter((r): r is ReportRow => r !== null))
const status = computed(() => {
  const why = state.value.reasonKey === undefined ? '' : t(state.value.reasonKey, state.value.reasonParams ?? {})

  return t(`setup.compass.phase.${state.value.phase}`, { why })
})
</script>

<style lang="postcss" scoped>
.cal-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  min-height: 0;
  padding: var(--space-4) var(--space-6);
  overflow: auto;
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.learn {
  width: 420px;
}

fieldset.block {
  padding: var(--space-2) var(--space-3);
  margin: 0;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-md);
}

.title {
  margin: 0;
  font-size: var(--font-size-lg);
  font-weight: 600;
}

.block {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  max-width: 760px;
}

.label {
  margin: 0;
  font-size: var(--font-size-md);
  font-weight: 600;
}

.note {
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

.status {
  margin: 0;
  font-weight: 500;
}

.status.failed {
  color: var(--color-error);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.compasses {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: 0;
  margin: 0;
  list-style: none;
}

.compass {
  display: grid;
  grid-template-columns: 8em minmax(0, 1fr) 4em;
  gap: var(--space-3);
  align-items: center;
}

.pct,
.number {
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.reports {
  border-collapse: collapse;
}

.reports th,
.reports td {
  padding: var(--space-1) var(--space-3);
  text-align: left;
}

.reports thead th {
  font-size: var(--font-size-sm);
  font-weight: 500;
  color: var(--color-text-muted);
}

.ok {
  color: var(--color-ok);
}

.bad {
  color: var(--color-error);
}
</style>
