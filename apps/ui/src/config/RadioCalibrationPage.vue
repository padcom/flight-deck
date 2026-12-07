<template>
  <section class="cal-page" :aria-label="title" data-screen="ConfigRadioInput">
    <header class="head">
      <h2 class="title">{{ title }}</h2>
      <CommandButton command="params.write" look="primary" icon-position="left" />
    </header>
    <p v-if="channels.length === 0" class="note" data-testid="radio-none">{{ t('setup.radio.noRc') }}</p>
    <ul v-else class="bars" data-testid="radio-bars">
      <li
        v-for="bar in bars"
        :key="bar.channel"
        class="bar-row"
        :data-channel="bar.channel"
        :data-role="bar.role ?? undefined"
      >
        <span class="name">
          {{ t('setup.radio.channel', { n: bar.channel }) }}
          <span v-if="bar.role !== null" class="role">{{ t(`setup.radio.role.${bar.role}`) }}</span>
        </span>
        <span
          class="bar"
          role="meter"
          :aria-label="t('setup.radio.channel', { n: bar.channel })"
          :aria-valuemin="PULSE_RANGE.low"
          :aria-valuemax="PULSE_RANGE.high"
          :aria-valuenow="bar.pulse"
        >
          <span class="fill" :style="{ width: percent(bar.pulse) }" />
          <span v-if="bar.min > 0" class="mark min" :style="{ left: percent(bar.min) }" />
          <span v-if="bar.max > 0" class="mark max" :style="{ left: percent(bar.max) }" />
        </span>
        <span class="pulse" data-testid="radio-pulse">
          {{ bar.pulse > 0 ? t('setup.radio.pulse', { pulse: bar.pulse }) : '–' }}
        </span>
        <Checkbox
          v-if="params.has(reversal(bar.channel))" :model-value="shownValue(params.facts(reversal(bar.channel))) === 1"
          :aria-label="t('setup.radio.reversedOf', { n: bar.channel })" :data-reversed="bar.channel"
          @update:model-value="on => params.draft(reversal(bar.channel), on ? 1 : 0)"
        >{{ t('setup.radio.reversed') }}</Checkbox>
      </li>
    </ul>
    <div class="block">
      <p class="note warn">{{ t('setup.radio.warning') }}</p>
      <p class="status" data-testid="radio-status" :data-phase="radio.phase" role="status">
        {{ t(`setup.radio.phase.${radio.phase}`) }}
      </p>
      <div class="actions">
        <CommandButton command="cal.radio.start" look="primary" icon-position="none" />
        <CommandButton command="cal.radio.next" look="flight" icon-position="none" />
        <CommandButton command="cal.radio.save" icon-position="none" />
        <CommandButton command="cal.radio.cancel" icon-position="none" />
        <CommandButton command="vehicle.bind.ask" icon-position="none" />
      </div>
    </div>
    <table v-if="reviewed" class="review" data-testid="radio-review">
      <thead>
        <tr>
          <th scope="col">{{ t('setup.radio.col.channel') }}</th>
          <th scope="col">{{ t('setup.radio.col.min') }}</th>
          <th scope="col">{{ t('setup.radio.col.max') }}</th>
          <th scope="col">{{ t('setup.radio.col.trim') }}</th>
          <th scope="col">{{ t('setup.radio.col.written') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="r in rows" :key="r.channel" :data-review="r.channel" :data-valid="r.valid ? 'true' : 'false'">
          <th scope="row">{{ t('setup.radio.channel', { n: r.channel }) }}</th>
          <td v-for="cell in r.cells" :key="cell.param" class="number" :data-param="cell.param" :data-status="cell.status">
            {{ cell.value }}
          </td>
          <td>{{ r.valid ? t(`setup.radio.written.${r.cells[0]!.status}`) : t('setup.radio.notWritten') }}</td>
        </tr>
      </tbody>
    </table>
  </section>
</template>

<script setup lang="ts">
// Mission Planner's Radio Calibration page (ConfigRadioInput): a bar for each RC channel, live from RC_CHANNELS, named by the
// channel map (RCMAP_ROLL, PITCH, THROTTLE, YAW); and the calibration (config/radioCal.ts): the user moves every stick and
// switch to its ends while the extremes are kept (marked on the bars), then centres the sticks with the throttle down for the
// trims, then reviews RCn_MIN, MAX and TRIM and saves them, which writes each through the parameter store and reads it back
// (the review then says how each went). The buttons are commands (commands/calibration.ts).
import { Checkbox } from '@flight-deck/design'
import { shownValue, statusOf } from '@flight-deck/param-metadata'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCalibration } from '../backend/calibration'
import { useParams } from '../backend/params'
import { useVehicle } from '../backend/vehicle'
import { type ChannelResult, PULSE_RANGE, barValue, channelRoles, radioBars, radioResults } from './radioCal'

defineProps<{
  /** Its title. */
  title: string
}>()

/** A cell of the review: a parameter, its value, and where its write is. */
interface Cell {
  /** The parameter. */
  param: string
  /** The value found. */
  value: number
  /** Where its write is. */
  status: string
}

const { t } = useI18n()
const calibration = useCalibration()
const params = useParams()
const vehicle = useVehicle()

/**
 * The parameter that turns a channel round.
 *
 * @param channel the channel
 * @returns its name
 */
const reversal = (channel: number): string => `RC${channel}_REVERSED`

const radio = computed(() => calibration.radio.value)
const channels = computed(() => vehicle.state.value.rc?.channels ?? [])
const roles = computed(() => channelRoles(name => params.facts(name).vehicle))
const bars = computed(() => radioBars(channels.value, radio.value, roles.value))
const reviewed = computed(() => radio.value.phase === 'review' || radio.value.phase === 'saved')

/**
 * The review's cells of a channel: RCn_MIN, MAX and TRIM.
 *
 * @param r what the calibration found for it
 * @returns the cells
 */
function cellsOf(r: ChannelResult): Cell[] {
  return ([['MIN', r.min], ['MAX', r.max], ['TRIM', r.trim]] as const).map(([kind, value]) => {
    const param = `RC${r.channel}_${kind}`

    return { param, value, status: statusOf(params.facts(param)) }
  })
}

const rows = computed(() => radioResults(radio.value).map(r => ({ channel: r.channel, valid: r.valid, cells: cellsOf(r) })))

/**
 * Where a pulse is on its bar, as a CSS length.
 *
 * @param pulse the pulse (µs)
 * @returns the percent
 */
function percent(pulse: number): string {
  return `${Math.round(Math.min(1, Math.max(0, barValue(pulse))) * 100)}%`
}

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

.note {
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

.note.warn {
  color: var(--color-warn);
}

.status {
  margin: 0;
  font-weight: 500;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.bars {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  max-width: 760px;
  padding: 0;
  margin: 0;
  list-style: none;
}

.bar-row {
  display: grid;
  grid-template-columns: 12em minmax(0, 1fr) 6em 8em;
  gap: var(--space-3);
  align-items: center;
}

.role {
  margin-left: var(--space-1);
  font-size: var(--font-size-sm);
  color: var(--color-accent);
}

.bar {
  position: relative;
  height: 12px;
  overflow: hidden;
  background: var(--color-surface-raised);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
}

.fill {
  position: absolute;
  inset: 0 auto 0 0;
  background: var(--color-accent);
}

.mark {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 2px;
  background: var(--color-error);
}

.pulse,
.number {
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.review {
  border-collapse: collapse;
}

.review th,
.review td {
  padding: var(--space-1) var(--space-3);
  text-align: left;
}

.review thead th {
  font-size: var(--font-size-sm);
  font-weight: 500;
  color: var(--color-text-muted);
}
</style>
