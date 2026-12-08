<template>
  <section class="cal-page" :aria-label="title" data-screen="ConfigRadioInput">
    <header class="head">
      <h2 class="title">{{ title }}</h2>
      <CommandButton command="params.write" look="primary" icon-position="left" />
    </header>
    <p v-if="channels.length === 0" class="note" data-testid="radio-none">{{ t('setup.radio.noRc') }}</p>
    <div v-else class="radio" data-testid="radio-bars">
      <div v-if="sticks.length > 0" class="sticks">
        <div
          v-for="bar in sticks" :key="bar.channel" class="stick" :class="bar.role" :data-channel="bar.channel"
          :data-role="bar.role"
        >
          <RadioBarOf :bar="bar" :upright="bar.role === 'pitch' || bar.role === 'throttle'" />
        </div>
      </div>
      <div class="others">
        <div v-for="bar in others" :key="bar.channel" class="other" :data-channel="bar.channel">
          <RadioBarOf :bar="bar" />
        </div>
      </div>
    </div>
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
// Mission Planner's Radio Calibration page (ConfigRadioInput): the sticks by the channel map (RCMAP_ROLL, PITCH, THROTTLE, YAW),
// roll and yaw lying, pitch and throttle standing, and a bar for each other RC channel, live from RC_CHANNELS. The calibration
// (config/radioCal.ts): the user moves every stick and switch to its ends while the extremes are kept (marked on the bars), then
// centres the sticks with the throttle down for the trims, then reviews RCn_MIN, MAX and TRIM and saves them, which writes each
// through the parameter store and reads it back (the review then says how each went). The buttons are commands.
import { statusOf } from '@flight-deck/param-metadata'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCalibration } from '../backend/calibration'
import { useParams } from '../backend/params'
import { useVehicle } from '../backend/vehicle'
import RadioBarOf from './RadioBarOf.vue'
import { type ChannelResult, channelRoles, radioBars, radioResults } from './radioCal'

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

const radio = computed(() => calibration.radio.value)
const channels = computed(() => vehicle.state.value.rc?.channels ?? [])
const roles = computed(() => channelRoles(name => params.facts(name).vehicle))
const bars = computed(() => radioBars(channels.value, radio.value, roles.value))
const sticks = computed(() => bars.value.filter(bar => bar.role !== null))
const others = computed(() => bars.value.filter(bar => bar.role === null))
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

.radio {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
  gap: var(--space-5);
  max-width: 1100px;
}

.sticks {
  display: grid;
  grid-template: 'roll roll' auto 'pitch throttle' 260px 'yaw yaw' auto / 1fr 1fr;
  gap: var(--space-3) var(--space-4);
}

.roll {
  grid-area: roll;
}

.pitch {
  grid-area: pitch;
}

.throttle {
  grid-area: throttle;
}

.yaw {
  grid-area: yaw;
}

.others {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
  gap: var(--space-3) var(--space-4);
  align-content: start;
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
